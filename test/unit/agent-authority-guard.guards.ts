import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as GuardModule from "../../host/omo-bridge/agent-authority-guard.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { AGENT_AUTHORITY_REGISTRY } from "../../src/engine/index.ts";

// Mutation guards of the agent authority guard (improvement 474, host/omo-bridge/agent-authority-guard.ts): which sessions it
// covers, how it reads the engine registry, and that every refusal (missing, retired, fault) blocks and is logged.
type Modules = typeof GuardModule;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/agent-authority-guard.ts", anchor: "export function guardedSession(" },
	{ file: "host/omo-bridge/agent-authority-guard.ts", anchor: "export function refusal(" },
	{ file: "host/omo-bridge/agent-authority-guard.ts", anchor: "export default function agentAuthorityGuard(" },
];
export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "host/omo-bridge/agent-authority-guard.ts")); }

const MANAGED = { zgw_conv: "c1", zgw_role: "agent", zgw_agent: "a1", zgw_tool_authority: "managed" };
type Handler = (event: { toolName: string; toolCallId: string }, ctx: { sessionManager?: unknown }) => unknown;

function install(m: Modules, sessionContext: Record<string, string>, sessionKind = "interactive") {
	const events: string[] = [];
	let handler: Handler | undefined;
	const log: string[] = [];
	m.default({ sessionKind, sessionContext, on: (event: string, registered: unknown) => {
		events.push(event);
		if (event === "tool_call") handler = registered as Handler;
	} } as Parameters<Modules["default"]>[0], (line) => { log.push(line); });
	return { handler, count: events.length, events, log };
}
function withRegistry<T>(m: Modules, value: unknown, run: () => T): T {
	const store = globalThis as Record<symbol, unknown>;
	const saved = store[AGENT_AUTHORITY_REGISTRY];
	store[AGENT_AUTHORITY_REGISTRY] = value;
	try { return run(); } finally { store[AGENT_AUTHORITY_REGISTRY] = saved; }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only a managed interactive agent session with an agent id is covered", run: (m) => {
		ok(m.guardedSession({ sessionKind: "interactive", sessionContext: MANAGED }));
		for (const [kind, context] of [
			["interactive", { ...MANAGED, zgw_tool_authority: "legacy" }],
			["interactive", { zgw_conv: "c1", zgw_role: "agent", zgw_agent: "a1" }],
			["interactive", { ...MANAGED, zgw_agent: "" }],
			["interactive", { ...MANAGED, zgw_role: "main" }],
			["worker", { ...MANAGED, zgw_role: "work" }],
			["worker", MANAGED],
		] as const) strictEqual(m.guardedSession({ sessionKind: kind, sessionContext: context }), false, JSON.stringify([kind, context]));
		strictEqual(install(m, { zgw_conv: "main", zgw_role: "main" }).count, 0);
		strictEqual(install(m, MANAGED, "worker").count, 0);
		const covered = install(m, MANAGED);
		ok(covered.handler !== undefined);
		// The tool hook runs where the session lives only next to a loop-side registration (two-sided placement).
		deepStrictEqual(covered.events.sort(), ["session_start", "tool_call"]);
	} },
	{ name: "the registry decides: live registration passes, none or retired or malformed refuses", run: (m) => {
		const session = {}, registry = new WeakMap<object, unknown>();
		strictEqual(m.refusal(registry, session), m.AUTHORITY_MISSING);
		registry.set(session, { authority: {}, retired: false });
		strictEqual(m.refusal(registry, session), null);
		strictEqual(m.refusal(registry, {}), m.AUTHORITY_MISSING);
		for (const value of [{ retired: true }, { retired: "false" }, {}, null, 0, "x"]) {
			registry.set(session, value);
			strictEqual(m.refusal(registry, session), m.AUTHORITY_RETIRED, JSON.stringify(value));
		}
	} },
	{ name: "an unreadable registry or session throws instead of answering", run: (m) => {
		const session = {};
		for (const registry of [undefined, new Map([[session, { retired: false }]]), {}]) {
			let thrown = false;
			try { m.refusal(registry, session); } catch { thrown = true; }
			ok(thrown, String(registry));
		}
		for (const bad of [undefined, null, "session"]) {
			let thrown = false;
			try { m.refusal(new WeakMap(), bad); } catch { thrown = true; }
			ok(thrown, String(bad));
		}
	} },
	{ name: "the hook passes a governed call silently and blocks and logs a missing authority", run: (m) => {
		const session = {}, registry = new WeakMap<object, unknown>([[session, { retired: false }]]);
		const { handler, log } = install(m, MANAGED);
		withRegistry(m, registry, () => {
			strictEqual(handler?.({ toolName: "write", toolCallId: "t1" }, { sessionManager: session }), undefined);
			deepStrictEqual(log, []);
			const result = handler?.({ toolName: "webfetch", toolCallId: "t2" }, { sessionManager: {} }) as { block: boolean; reason: string };
			strictEqual(result.block, true);
			ok(result.reason.startsWith(`${m.AUTHORITY_MISSING}:`), result.reason);
		});
		deepStrictEqual(log, [`agent authority guard: refused agent=a1 conv=c1 tool=webfetch call=t2 reason=${m.AUTHORITY_MISSING}`]);
	} },
	{ name: "a fault while checking blocks with the guard failure reason", run: (m) => {
		const session = {};
		const { handler, log } = install(m, MANAGED);
		for (const registry of [new Proxy(new WeakMap([[session, { retired: false }]]), {}), undefined]) {
			const result = withRegistry(m, registry, () => handler?.({ toolName: "read", toolCallId: "t3" }, { sessionManager: session })) as { block: boolean; reason: string };
			strictEqual(result.block, true);
			ok(result.reason.startsWith(`${m.GUARD_FAILED}:`), result.reason);
		}
		const missing = withRegistry(m, new WeakMap(), () => handler?.({ toolName: "read", toolCallId: "t4" }, {})) as { reason: string };
		ok(missing.reason.startsWith(`${m.GUARD_FAILED}:`), missing.reason);
		strictEqual(log.length, 3);
		ok(log.every((line) => line.includes(`reason=${m.GUARD_FAILED} detail="`)), log.join("\n"));
	} },
];
