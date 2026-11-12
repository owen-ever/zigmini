/**
 * 294 item 5: the session (bridge) side of a granted agent tool operation. The gateway side (enginePolicy, delivery,
 * recipient check) is src/agent/tool-delivery.ts.
 *
 * - agentToolGatewayClient: the signed /internal/agent-tools/* client, using the shared managed-call proof.
 * - installAgentToolBinding: keeps the rotated bind secret for the session.
 * - execSessionSpawn: item 6 runRestricted over the engine's exec-session handle.
 */
import { createSecretKey, randomBytes, type KeyObject } from "node:crypto";
import { parseManagedCallIdentity, type ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { runRestricted, type ExecHandle, type RestrictedResult, type Shell, type Spawn } from "./agent-execution.ts";
import { buildManagedCallProof, type ManagedCallContext } from "./managed-call.ts";

export const AGENT_TOOL_ROUTES = {
	request: "/internal/agent-tools/request",
	action: "/internal/agent-tools/action",
	reserve: "/internal/agent-tools/reserve",
	start: "/internal/agent-tools/start",
	result: "/internal/agent-tools/result",
	policy: "/internal/agent-tools/policy",
	policyAck: "/internal/agent-tools/policy-ack",
} as const;
export type AgentToolRoute = keyof typeof AGENT_TOOL_ROUTES;
export const agentToolCall = (toolCallId: string) => `agent-tool:${toolCallId}`;

/** Signed client for the internal routes. Identity comes from the trusted binding, never from the body. */
export function agentToolGatewayClient(input: {
	context: (toolCallId: string) => ManagedCallContext;
	base: string;
	token: () => string;
	fetch?: typeof fetch;
}) {
	const send = async (route: AgentToolRoute, toolCallId: string, body: unknown): Promise<unknown> => {
		const path = AGENT_TOOL_ROUTES[route];
		const method = route === "policy" ? "GET" : "POST";
		const bytes = new TextEncoder().encode(method === "GET" ? "" : JSON.stringify(body));
		const proof = buildManagedCallProof(input.context(toolCallId), { method, route: path, operation: `agent_tool.${route}`, body: bytes, nonce: randomBytes(32).toString("hex") });
		const response = await (input.fetch ?? fetch)(new URL(path, input.base), {
			method, redirect: "error", ...(method === "GET" ? {} : { body: bytes }),
			headers: { authorization: `Bearer ${input.token()}`, "content-type": "application/json", "x-zigmini-managed-call": Buffer.from(JSON.stringify(proof)).toString("base64") },
		});
		const result: unknown = await response.json();
		if (!response.ok) throw new Error(typeof (result as { error?: unknown })?.error === "string" ? (result as { error: string }).error : `agent_tool_http_${response.status}`);
		return result;
	};
	return { send };
}
export type { ManagedCallIdentity };

/** The engine's process-session handle (bash/monitor). Item 6 runs the confined command through it. */
export interface EngineExecSessions {
	spawn(argv: readonly string[], options: { cwd: string; env: Record<string, string>; stdin: "ignore" }): ExecHandle;
}
export function execSessionSpawn(sessions: EngineExecSessions): Spawn {
	return (argv, options) => sessions.spawn(argv, { cwd: options.cwd, env: options.env, stdin: "ignore" });
}
export function runConfined(sessions: EngineExecSessions, input: { root: string; shell: Shell; script: string; signal?: AbortSignal; timeoutMs?: number }): Promise<RestrictedResult> {
	return runRestricted({ ...input, spawn: execSessionSpawn(sessions) });
}

/** Session side of the Hub bind (zgw.agent_tool_bind): keeps the rotated secret to sign /internal/agent-tools calls. */
export interface AgentToolBindExtension {
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void };
	on(event: "session_start" | "session_shutdown", handler: (event: unknown, ctx: { readonly sessionManager: ManagedCallContext["nativeInstance"] }) => unknown): void;
}
export function installAgentToolBinding(pi: AgentToolBindExtension): {
	context(toolCallId: string, inputId: string, activationId?: string | null): ManagedCallContext | null;
	/** The bound agent incarnation (lifecycle epoch); null before the Hub bound this session. */
	lifecycleEpoch(): number | null;
} {
	let manager: ManagedCallContext["nativeInstance"] | undefined;
	let bound: { identity: Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId" | "activationId">; secret: KeyObject } | null = null;
	pi.on("session_start", (_event, ctx) => { manager = ctx.sessionManager; bound = null; });
	pi.on("session_shutdown", () => { manager = undefined; bound = null; });
	pi.rpc.handle("zgw.agent_tool_bind", (data) => {
		const value = data as { secret?: unknown; identity?: Record<string, unknown> } | null;
		if (!value || typeof value.secret !== "string" || !/^[a-f0-9]{64}$/.test(value.secret) || !value.identity || !manager) throw new Error("agent_tool_bind_invalid");
		const identity = parseManagedCallIdentity({ ...value.identity, inputId: "pending", toolCallId: "pending", logicalCallId: "pending", activationId: null });
		if (identity.role !== "agent" || identity.agentId !== pi.sessionContext.zgw_agent || identity.convId !== pi.sessionContext.zgw_conv ||
			identity.durableSessionId !== manager.getSessionId() || identity.sessionPath !== manager.getSessionFile()) throw new Error("agent_tool_bind_mismatch");
		const { inputId: _i, toolCallId: _t, logicalCallId: _l, activationId: _a, ...rest } = identity;
		bound = { identity: rest, secret: createSecretKey(Buffer.from(value.secret, "hex")) };
		return { ok: true };
	});
	return {
		lifecycleEpoch: () => bound?.identity.lifecycleEpoch ?? null,
		context(toolCallId, inputId, activationId = null) {
			const current = bound, native = manager;
			if (!current || !native) return null;
			const identity = parseManagedCallIdentity({ ...current.identity, inputId, toolCallId, logicalCallId: agentToolCall(toolCallId), activationId });
			return { native: { sessionManager: native }, nativeInstance: native, identity, secret: current.secret,
				currentIdentity: () => (bound === current ? identity : null) };
		},
	};
}
