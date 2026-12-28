import type { InboxServer } from "./inbox-server.ts";

// Work 0f5a41be: reads from the frames of the gateway's engine link what started each turn of main. Type imports only, so the day
// measurement can use this file with the server of another tree.

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

export type Cause = "goal" | "monitor_line" | "monitor_end_by_main" | "monitor_end_by_itself" | "work_report" | "watcher_alert" | "booked_check" | "owner" | "other";

export interface Update {
	readonly id: string;
	readonly workId: string;
	readonly kind: string;
	readonly summary: string;
	readonly details: unknown;
}

export interface Turn {
	readonly at: number;
	readonly sessionId: string;
	/** Every input before the first answer; the first one started the turn. */
	readonly inputs: readonly { readonly type: string; readonly text: string }[];
}

const textOf = (content: unknown): string => typeof content === "string" ? content
	: Array.isArray(content) ? content.flatMap((part) => record(part) && typeof part.text === "string" ? [part.text] : []).join("\n") : "";

/** The engine sessions of main: every session the gateway opened that is not a work's. */
export function mainSessions(server: InboxServer): Set<string> {
	const opens = new Map<string, string>();
	const ids = new Set<string>();
	for (const { direction, frame } of server.rpcWire) {
		if (direction === "gateway-to-native" && frame.type === "open_session" && typeof frame.sessionPath === "string") opens.set(String(frame.id), frame.sessionPath);
		if (direction !== "native-to-gateway" || frame.type !== "response" || !record(frame.data) || typeof frame.data.sessionId !== "string") continue;
		const path = opens.get(String(frame.id));
		if (path !== undefined && !path.includes("zgw-work-")) ids.add(frame.data.sessionId);
	}
	return ids;
}

/** The turns of main from wire frame `from` on. */
export function mainTurns(server: InboxServer, from = 0): Turn[] {
	const sessions = mainSessions(server);
	const turns: { at: number; sessionId: string; inputs: { type: string; text: string }[]; answered: boolean }[] = [];
	for (const { direction, at, frame } of server.rpcWire.slice(from)) {
		if (direction !== "native-to-gateway" || typeof frame.sessionId !== "string" || !sessions.has(frame.sessionId)) continue;
		if (frame.type === "agent_start") turns.push({ at, sessionId: frame.sessionId, inputs: [], answered: false });
		const turn = turns.filter((one) => one.sessionId === frame.sessionId).at(-1);
		if (frame.type !== "message_start" || !turn || !record(frame.message)) continue;
		if (frame.message.role === "assistant") turn.answered = true;
		else if (!turn.answered) turn.inputs.push({ type: typeof frame.message.customType === "string" ? frame.message.customType : String(frame.message.role), text: textOf(frame.message.content) });
	}
	return turns.map(({ at, sessionId, inputs }) => ({ at, sessionId, inputs }));
}

export function causeOf(input: { readonly type: string; readonly text: string }, updates: ReadonlyMap<string, Update>): Cause {
	if (input.type === "user") return "owner";
	if (input.type === "goal-continuation") return "goal";
	if (input.type === "senpi-monitor:notification") {
		if (!/watcher (?:completed|exited|killed|timed_out|signal_)/.test(input.text)) return "monitor_line";
		return /watcher killed(?! at deadline)/.test(input.text) ? "monitor_end_by_main" : "monitor_end_by_itself";
	}
	if (input.type !== "zgw.work_update") return "other";
	const notice = JSON.parse(input.text) as { readonly update_ids: readonly string[] };
	const details = notice.update_ids.map((id) => updates.get(id)?.details).filter(record);
	if (details.some((one) => one.source === "watcher" && one.verdict === "check")) return "booked_check";
	return details.some((one) => one.source === "watcher" || String(one.reason).startsWith("reconcile_")) ? "watcher_alert" : "work_report";
}

/** What started a turn. */
export const cause = (turn: Turn, updates: ReadonlyMap<string, Update> = new Map()): Cause => turn.inputs[0] ? causeOf(turn.inputs[0], updates) : "other";

/** Resolves when `done` answers a value; it is asked again at every frame of the engine link. */
export async function until<T>(server: InboxServer, label: string, done: () => T | undefined | null | false, timeoutMs = 60_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const mark = server.rpcWire.length;
		const value = done();
		if (value) return value;
		const left = deadline - Date.now();
		if (left <= 0) throw new Error(`main_watch_timeout:${label}`);
		await server.waitWire(label, () => true, mark, left);
	}
}

export async function workRequest<T>(server: InboxServer, operation: string, payload: Record<string, unknown>, sourceSessionPath = server.mainPath): Promise<T> {
	const response = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, payload, sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, crypto.randomUUID()]) }),
		signal: AbortSignal.timeout(90_000),
	});
	if (response.status !== 200) throw new Error(`work_${operation}:${response.status}:${await response.text()}`);
	return response.json() as Promise<T>;
}

/** Every update of these works, with the details that tell a watcher's alert from a report. */
export async function workUpdates(server: InboxServer, workIds: readonly string[], sourceSessionPath?: string): Promise<Map<string, Update>> {
	const updates = new Map<string, Update>();
	for (const workId of workIds) {
		const state = await workRequest<{ updates: Update[] }>(server, "get", { work_id: workId, include_observations: true, limit: 100 }, sourceSessionPath);
		for (const update of state.updates) updates.set(update.id, update);
	}
	return updates;
}

export interface ModelState {
	readonly results: Readonly<Record<string, string>>;
	readonly inputs: readonly { readonly at: number; readonly actor: string; readonly input: string }[];
	readonly tools: readonly { readonly function: { readonly name: string; readonly description: string; readonly parameters: unknown } }[];
	readonly system: string;
	readonly works: Readonly<Record<string, { readonly id: string; readonly path: string }>>;
}

export function modelControl(server: InboxServer) {
	const call = async (path: string, init?: RequestInit) => {
		const response = await fetch(`${server.harness.fakeModelUrl}${path}`, { ...init, signal: AbortSignal.timeout(120_000) });
		if (!response.ok) throw new Error(`main_watch_model:${path}:${response.status}`);
		return response;
	};
	return {
		rules: (rules: Readonly<Record<string, readonly unknown[]>>, delayMs?: number) => call("/__rules", { method: "POST", body: JSON.stringify({ rules, delayMs }) }),
		entered: (name: string) => call(`/__entered/${name}`),
		release: (name: string) => call(`/__release/${name}`),
		releaseAll: () => call("/__release-all"),
		state: async () => await (await call("/__state")).json() as ModelState,
	};
}

/** An eval cell of main that calls engine tools and prints each answer or refusal. */
export const cell = (code: string) => ({ tool: "eval", args: { language: "js", summary: "scripted main", code } });
export const monitorCell = (args: Readonly<Record<string, unknown>>) =>
	cell(`try { const r = await tool.monitor(${JSON.stringify(args)}); print("STARTED " + r.text); } catch (e) { print("REFUSED " + (e?.message ?? e)); }`);
