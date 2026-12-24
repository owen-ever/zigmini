/**
 * The registered agent's own permission tools (zgw_tool_catalog, zgw_tool_status, zgw_tool_request). They read the
 * agent's current grants through the signed policy route and ask the owner for one more through the request route; none
 * of them runs another tool or widens anything by itself.
 *
 * zgw_tool_request records its own call as a held zgw_tool_status operation (agent-op:<toolCallId>), the way the engine
 * records a held call. After the owner allows the card, the gateway runs that status call once and continues the agent's
 * work with its result, so the agent learns the new permission without a second request.
 */
import { AGENT_TOOLS, agentToolKey, ASIDE_OPERATIONS, heldToolRequest, TOOL_REQUEST_TOOLS, type EngineToolInfo } from "../../src/agent/tool-catalog.ts";
import { agentToolOperationId } from "../../src/agent/tool-delivery.ts";
import type { ToolSourceKind } from "../../src/agent/tool-permission-types.ts";
import type { installAgentToolBinding } from "./agent-tool-permissions.ts";

export { TOOL_REQUEST_TOOLS };

/** The agent prompt section: ask through the permission flow, never point the owner at a settings screen. */
export const TOOL_REQUEST_RULES = "Tool permissions: when you need a tool that you do not have, or a tool answers permission_pending or " +
	"permission_denied, call that tool or ask for it with zgw_tool_request (zgw_tool_catalog lists the tools you can ask for). " +
	"The owner answers in the inbox and your work continues after an allow. Never ask the owner to switch a setting on or to open a " +
	"settings screen to give you a tool.";

const STATUS_TOOL = "zgw_tool_status";

/**
 * The catalog operation a request card records. A permission is per tool (owner decision 2026-11-13), so the operation is
 * optional: none means the tool's first catalog operation; a given one must be one of the tool's operations (zgw_aside also
 * takes its input names). Null for an unknown tool or operation.
 */
export function requestOperation(tool: string, operation: unknown): string | null {
	const known = agentToolKey(tool);
	if (!known) return null;
	if (operation === undefined) return known.operations[0]!;
	if (typeof operation !== "string") return null;
	const catalog = tool === "zgw_aside" && Object.hasOwn(ASIDE_OPERATIONS, operation) ? ASIDE_OPERATIONS[operation]! : operation;
	return known.operations.includes(catalog) ? catalog : null;
}

const operationsOf = (tool: string): readonly string[] => agentToolKey(tool)?.operations ?? [];

/** The operations each tool holds in a policy read (/internal/agent-tools/policy); anything malformed holds nothing. */
export function heldOperations(policy: unknown): Record<string, string[]> {
	const operations = (policy as { operations?: unknown } | null)?.operations;
	if (operations === null || typeof operations !== "object" || Array.isArray(operations)) return {};
	const out: Record<string, string[]> = {};
	for (const [name, list] of Object.entries(operations as Record<string, unknown>)) {
		if (Array.isArray(list)) out[name] = list.filter((entry): entry is string => typeof entry === "string");
	}
	return out;
}

/** zgw_tool_catalog: every tool the agent can ask for, with its operations and the ones it holds now. */
export function catalogView(policy: unknown): { tools: { tool: string; label: string; about: string; operations: readonly string[]; granted: string[] }[] } {
	const held = heldOperations(policy);
	return { tools: AGENT_TOOLS.map((row) => ({ tool: row.name, label: row.label, about: row.about, operations: operationsOf(row.name), granted: held[row.name] ?? [] })) };
}

/** zgw_tool_status: the operations one tool (or every agent tool) holds now; access blocked means nothing can be asked. */
export function statusView(policy: unknown, tool: unknown): { blocked: boolean; tools: { tool: string; label: string; granted: string[] }[] } {
	const held = heldOperations(policy);
	const blocked = (policy as { missing?: unknown } | null)?.missing === "deny";
	const rows = AGENT_TOOLS.filter((row) => typeof tool !== "string" || tool === "" || row.name === tool);
	return { blocked, tools: rows.map((row) => ({ tool: row.name, label: row.label, granted: held[row.name] ?? [] })) };
}

type TreeEntry = { readonly id?: unknown; readonly parentId?: unknown; readonly type?: unknown; readonly message?: { readonly role?: unknown; readonly content?: unknown; readonly clientInputId?: unknown } };
/**
 * BC10: the native input id of the turn that made `toolCallId`, read from the session tree the way the engine reads it for the held call
 * (t03 _agentToolOrigin): the one assistant message that made the call, then its nearest user ancestor's clientInputId. Null when the
 * call is not in the tree, more than one message made it, the chain is broken or that input carried no native id.
 */
export async function callInputId(manager: { getEntries?(): readonly unknown[] | Promise<readonly unknown[]> }, toolCallId: string): Promise<string | null> {
	// Engine 5.1.188 reads entries asynchronously, 5.1.79 synchronously (work 0d5f1d7d).
	const entries = (await manager.getEntries?.() ?? []) as readonly TreeEntry[];
	const makers = entries.filter((entry) => entry.type === "message" && entry.message?.role === "assistant" && Array.isArray(entry.message.content) &&
		(entry.message.content as readonly { type?: unknown; id?: unknown }[]).some((part) => part?.type === "toolCall" && part.id === toolCallId));
	if (makers.length !== 1) return null;
	const byId = new Map(entries.map((entry) => [entry.id, entry]));
	const seen = new Set<unknown>();
	for (let id = makers[0]!.parentId; typeof id === "string" && !seen.has(id); id = byId.get(id)?.parentId) {
		seen.add(id);
		const entry = byId.get(id);
		if (entry === undefined) return null;
		if (entry.type === "message" && entry.message?.role === "user") return typeof entry.message.clientInputId === "string" ? entry.message.clientInputId : null;
	}
	return null;
}
/** The input id signed when the call's turn input has no native id; the Hub maps it to no owner input, so it makes no card. */
const unnamedInput = (toolCallId: string) => `agent-tool-input:${toolCallId}`;
/** The signed /internal/agent-tools context of one tool call: its identity names the native input of the call's turn (BC10). */
export async function signedToolContext(binding: Pick<ReturnType<typeof installAgentToolBinding>, "context">, toolCallId: string, activationId: string | null) {
	const unnamed = binding.context(toolCallId, unnamedInput(toolCallId), activationId);
	if (!unnamed) return null;
	const inputId = await callInputId(unnamed.nativeInstance as { getEntries?(): readonly unknown[] | Promise<readonly unknown[]> }, toolCallId);
	// The read awaits: a rebind or a new session meanwhile signs nothing with a tree it did not read.
	const context = binding.context(toolCallId, inputId ?? unnamedInput(toolCallId), activationId);
	return context?.nativeInstance === unnamed.nativeInstance ? context : null;
}

type Gateway = (route: "policy" | "request", toolCallId: string, body: unknown) => Promise<unknown>;
interface RequestTool {
	name: string; label: string; description: string; parameters: unknown;
	execute(id: string, params: Record<string, unknown>): Promise<unknown>;
}
const answer = (value: unknown) => ({ content: [{ type: "text", text: JSON.stringify(value) }], details: value });

/**
 * Registers the three tools. The card key is the requested tool's winning registration in the engine registry (getAllTools sourceInfo,
 * BC3); without a registry row, `info` (a registered tool's schema and source) gives the catalog key of the name (legacy).
 */
export function registerToolRequest(pi: { registerTool(tool: RequestTool): void; appendEntry(name: string, data: unknown): void;
	getAllTools?(): readonly { readonly name: string; readonly parameters?: unknown; readonly sourceInfo?: EngineToolInfo["sourceInfo"] }[] }, deps: {
	gateway: Gateway;
	info: (name: string) => { readonly parameters?: unknown; readonly source?: string } | undefined;
}): void {
	const names = AGENT_TOOLS.map((row) => row.name);
	pi.registerTool({
		name: "zgw_tool_catalog", label: "Tool catalog",
		description: "List the tools you can ask the owner for, with their operations and the operations you already hold. A permission covers the whole tool.",
		parameters: { type: "object", properties: {}, additionalProperties: false },
		async execute(toolCallId) { return answer(catalogView(await deps.gateway("policy", toolCallId, null))); },
	});
	pi.registerTool({
		name: STATUS_TOOL, label: "Tool permission status",
		description: "Show which tools (and their operations) you hold now. Holding a tool means every operation of it.",
		parameters: { type: "object", properties: { tool: { type: "string", enum: names } }, additionalProperties: false },
		async execute(toolCallId, params) { return answer(statusView(await deps.gateway("policy", toolCallId, null), params.tool)); },
	});
	const requested = new Set<string>();
	pi.registerTool({
		name: "zgw_tool_request", label: "Tool permission request",
		description: "Ask the owner for permission to use a tool. The permission covers every operation of that tool. The owner sees one card in " +
			"the inbox; after an allow your work continues with the new permission. Use it when you need a tool you do not hold. Do not ask the owner " +
			"to change settings instead.",
		parameters: { type: "object", required: ["tool"], additionalProperties: false, properties: {
			tool: { type: "string", enum: names },
			operation: { type: "string", minLength: 1, maxLength: 64 },
			reason: { type: "string", minLength: 1, maxLength: 500 },
		} },
		async execute(toolCallId, params) {
			const tool = typeof params.tool === "string" ? params.tool : "";
			const operation = requestOperation(tool, params.operation);
			if (operation === null) return answer({ ok: false, refused: "unknown_tool_operation", tools: catalogView(null).tools.map((row) => ({ tool: row.tool, operations: row.operations })) });
			const policy = await deps.gateway("policy", toolCallId, null);
			// Any operation of the tool held means the whole tool is held: no second card.
			if ((heldOperations(policy)[tool] ?? []).length > 0) return answer({ ok: true, state: "granted", tool });
			if ((policy as { missing?: unknown } | null)?.missing === "deny") return answer({ ok: false, refused: "permission_denied", reason: "agent_access_blocked" });
			const operationId = agentToolOperationId(toolCallId);
			if (!requested.has(operationId)) {
				requested.add(operationId);
				pi.appendEntry("agent_tool_operation", { operationId, requestId: `agent-tool-request:${operationId}`, toolName: STATUS_TOOL, toolCallId, input: { tool }, path: "direct" });
			}
			const registered = pi.getAllTools?.().find((entry) => entry.name === tool);
			const info = deps.info(tool);
			const source = info?.source;
			const sourceKind = source === "builtin" || source === "extension" || source === "mcp" ? source as ToolSourceKind : undefined;
			const { toolKey } = registered?.sourceInfo
				? heldToolRequest({ name: tool, parameters: registered.parameters ?? null, sourceInfo: registered.sourceInfo }, {})
				: heldToolRequest({ name: tool, parameters: info?.parameters ?? null, ...(sourceKind ? { sourceKind } : {}) }, {});
			const reason = typeof params.reason === "string" && params.reason !== "" ? { reason: params.reason } : {};
			try {
				const card = await deps.gateway("request", toolCallId, { operation, toolKey, args: { tool, operation, ...reason }, scope: null }) as { requestId?: unknown };
				return answer({ ok: false, state: "permission_pending", requestId: card.requestId, operationId,
					note: "The owner sees a card in the inbox. Your work continues after the answer." });
			} catch (error) {
				requested.delete(operationId);
				return answer({ ok: false, refused: "permission_request_failed", reason: error instanceof Error ? error.message : "unknown" });
			}
		},
	});
}
