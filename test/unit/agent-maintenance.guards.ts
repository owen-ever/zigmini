import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Maintenance from "../../src/maintenance.ts";
import type * as Continuity from "../../host/omo-bridge/continuity-control.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = { readonly maintenance: typeof Maintenance; readonly continuity: typeof Continuity };
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/maintenance.ts", anchor: 'row.kind !== "interactive" ||', lines: 4 },
	{ file: "host/omo-bridge/continuity-control.ts", anchor: 'pi.sessionKind === "interactive" &&', lines: 4 },
];

const main = {
	sessionId: "main-handle", durableSessionId: "main-native", sessionPath: "/sessions/main.jsonl",
	status: "open", kind: "interactive", attachments: 1, context: { zgw_role: "main", zgw_conv: "main" },
};
const agent = {
	...main, sessionId: "agent-handle", durableSessionId: "agent-native", sessionPath: "/sessions/agent.jsonl",
	context: { zgw_role: "agent", zgw_conv: "agent-conversation" },
};
const idle = {
	isStreaming: false, isCompacting: false, isBashRunning: false,
	pendingMessageCount: 0, retryAttempt: 0, pendingQuestions: [],
};

async function inspect(m: Modules, options: {
	readonly row?: typeof agent;
	readonly ownerPath?: string;
	readonly readiness?: Record<string, unknown>;
	readonly state?: Record<string, unknown>;
} = {}) {
	// Given two owned sessions and only an external RPC transport fake.
	const row = options.row ?? agent;
	const calls: { type: string; params?: Record<string, unknown> }[] = [];
	const reason = await m.maintenance.nativeMaintenanceBlocker(async (type, params) => {
		calls.push({ type, params });
		if (type === "get_protocol_info") return { mode: "multi", capabilities: ["session_kind", "session_context", "durable_session_id"] };
		if (type === "list_sessions") return { sessions: [main, row] };
		const session = params?.sessionId === main.sessionId ? main : row;
		if (type === "extension_request") return {
			version: 1, status: "ready", reason: null, sessionPath: session.sessionPath, sessionId: session.durableSessionId,
			...(session === row ? options.readiness : {}),
		};
		if (type === "get_state") return { ...idle, ...(session === row ? options.state : {}) };
		throw new Error(`unexpected_rpc:${type}`);
	}, new Map([[main.sessionId, main.sessionPath], [row.sessionId, options.ownerPath ?? row.sessionPath]]), AbortSignal.timeout(1000));
	return { reason, calls };
}

async function withContinuity(m: Modules, run: (f: {
	ready(): unknown; forced(): unknown; wake(data: unknown): void;
	readonly context: Continuity.ContinuityContext;
	readonly goalStoreFile: string;
}) => Promise<void>, options: { role?: string; kind?: string; conv?: string } = {}): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-maintenance-"));
	try {
		const goalStoreFile = join(dir, "goal.json");
		const context: Continuity.ContinuityContext = {
			goalStoreFile, isIdle: () => true, hasPendingMessages: () => false, isCompacting: () => false,
			sessionManager: {
				getSessionId: () => agent.durableSessionId, getSessionFile: () => agent.sessionPath,
				getEntries: () => [], getBranch: () => [],
			},
		};
		const rpc = new Map<string, () => unknown>();
		const events = new Map<string, (data: unknown) => void>();
		m.continuity.default({
			sessionKind: options.kind ?? "interactive",
			sessionContext: { zgw_role: options.role ?? "agent", zgw_conv: options.conv ?? "agent-conversation" },
			on(_event, handler) { handler({}, context); },
			events: { on(name, handler) { events.set(name, handler); return () => { events.delete(name); }; } },
			rpc: { handle(name, handler) { rpc.set(name, handler); } },
		});
		await run({
			context, goalStoreFile, ready: () => rpc.get("zgw.continuity_readiness")?.(),
			forced: () => rpc.get("zgw.continuity_readiness_forced")?.(),
			wake: data => events.get("wake_source_state")?.(data),
		});
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "main and agent both require matching continuity readiness and quiet state", async run(m) {
		// When readiness is requested, then both sessions pass through the same RPC checks.
		const result = await inspect(m);
		strictEqual(result.reason, null);
		deepStrictEqual(result.calls.slice(2), [main, agent].flatMap(row => [
			{ type: "extension_request", params: { sessionId: row.sessionId, name: "zgw.continuity_readiness" } },
			{ type: "get_state", params: { sessionId: row.sessionId } },
		]));
	} },
	{ name: "agent owner path mismatch is rejected before its readiness request", async run(m) {
		const result = await inspect(m, { ownerPath: "/sessions/other.jsonl" });
		strictEqual(result.reason, "native_owner_unverified");
		strictEqual(result.calls.some(call => call.params?.sessionId === agent.sessionId), false);
	} },
	{ name: "unknown interactive role remains unverified even with a matching owner", async run(m) {
		const result = await inspect(m, { row: { ...agent, context: { ...agent.context, zgw_role: "unknown" } } });
		strictEqual(result.reason, "native_owner_unverified");
	} },
	{ name: "agent role on a worker is not admitted as an interactive owner", async run(m) {
		strictEqual((await inspect(m, { row: { ...agent, kind: "worker" } })).reason, "native_owner_unverified");
	} },
	{ name: "agent readiness identity mismatches cannot authorize maintenance", async run(m) {
		for (const readiness of [{ sessionPath: main.sessionPath }, { sessionId: main.durableSessionId }]) {
			strictEqual((await inspect(m, { readiness })).reason, "native_readiness_unproved");
		}
	} },
	{ name: "agent wake ownership and native pending input still block maintenance", async run(m) {
		strictEqual((await inspect(m, { readiness: { status: "unknown", reason: "native_wake_ownership" } })).reason, "native_native_wake_ownership");
		strictEqual((await inspect(m, { state: { pendingMessageCount: 1 } })).reason, "native_state_not_idle");
	} },
	{ name: "agent continuity requires initialized task ownership for normal and forced readiness", async run(m) {
		await withContinuity(m, async f => {
			for (const check of [f.ready, f.forced]) {
				deepStrictEqual(await check(), { version: 1, status: "unknown", reason: "task_registry_uninitialized", sessionId: agent.durableSessionId, sessionPath: agent.sessionPath });
			}
			f.wake({ source: "senpi-task", activeCount: 0 });
			for (const check of [f.ready, f.forced]) {
				deepStrictEqual(await check(), { version: 1, status: "ready", reason: null, sessionId: agent.durableSessionId, sessionPath: agent.sessionPath });
			}
		});
	} },
	{ name: "agent active wake ownership blocks both readiness modes", async run(m) {
		await withContinuity(m, async f => {
			f.wake({ source: "senpi-task", activeCount: 1 });
			for (const check of [f.ready, f.forced]) {
				deepStrictEqual(await check(), { version: 1, status: "unknown", reason: "native_wake_ownership", sessionId: agent.durableSessionId, sessionPath: agent.sessionPath });
			}
		});
	} },
	{ name: "agent forced readiness skips durable goal proof but normal readiness does not", async run(m) {
		await withContinuity(m, async f => {
			writeFileSync(f.goalStoreFile, JSON.stringify({ version: 1, goal: {
				id: "goal", threadId: agent.durableSessionId, objective: "fixture", status: "active",
				tokensUsed: 0, timeUsedSeconds: 0, createdAt: 1, updatedAt: 1,
			} }));
			f.wake({ source: "senpi-task", activeCount: 0 });
			deepStrictEqual(await f.ready(), { version: 1, status: "unknown", reason: "unfinished_goal", sessionId: agent.durableSessionId, sessionPath: agent.sessionPath });
			deepStrictEqual(f.forced(), { version: 1, status: "ready", reason: null, sessionId: agent.durableSessionId, sessionPath: agent.sessionPath });
		});
	} },
	{ name: "continuity still rejects unknown roles workers and missing conversation ownership", async run(m) {
		for (const options of [{ role: "unknown" }, { role: "work" }, { kind: "worker" }, { conv: "" }]) {
			await withContinuity(m, async f => {
				strictEqual(await f.ready(), undefined);
				strictEqual(f.forced(), undefined);
			}, options);
		}
	} },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return {
		maintenance: await import(join(root, "src/maintenance.ts")),
		continuity: await import(join(root, "host/omo-bridge/continuity-control.ts")),
	};
}
