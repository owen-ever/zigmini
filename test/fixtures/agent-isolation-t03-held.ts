/**
 * Agent isolation todo 3: the t03 engine's answer to zgw.agent_tool_inspect, for unit fakes that drive the production deliverer over a
 * real Store. The held call is the one the Store's request card describes: the card's tool call, tool and args, held in the card's
 * durable session on the active branch, from the native input the card is bound to. A card that is not bound answers an origin
 * without a native input id, as the engine does for a turn whose input carried none. An operation the Store has no card for answers
 * like a session that holds no such call.
 */
import type { Database } from "bun:sqlite";

/** The native input id unit cards are bound to (AgentToolRequestInput.originClientInputId). */
export const T03_INPUT = "input-t03-fixture";

export function heldInspection(store: object, operationId: string): Record<string, unknown> {
	const db = (store as { db: Database }).db;
	const row = db.query<{ source_tool_call_id: string; tool_key_json: string; args_json: string; durable_session_id: string; origin_client_input_id: string | null }, [string]>(
		`SELECT source_tool_call_id, tool_key_json, args_json, durable_session_id, origin_client_input_id FROM agent_tool_requests
		WHERE logical_call_id = ? ORDER BY rowid DESC LIMIT 1`).get(operationId);
	if (!row) return { operationId, sessionId: "fixture-no-such-call", onBranch: false, origin: null, state: "unknown" };
	return {
		operationId, toolCallId: row.source_tool_call_id, toolName: (JSON.parse(row.tool_key_json) as { originalName: string }).originalName,
		input: JSON.parse(row.args_json) as unknown, sessionId: row.durable_session_id, onBranch: true, state: "held",
		origin: { userEntryId: "fixture-user", assistantEntryId: "fixture-assistant", ...(row.origin_client_input_id === null ? {} : { clientInputId: row.origin_client_input_id }) },
	};
}

/** A unit fake engine command that also answers zgw.agent_tool_inspect the way the t03 engine does. */
export function withHeldInspection(command: (type: string, params: Record<string, unknown>) => Promise<unknown>, store: () => object) {
	return async (type: string, params: Record<string, unknown>): Promise<unknown> =>
		type === "zgw.agent_tool_inspect" ? heldInspection(store(), String(params.operationId)) : command(type, params);
}
