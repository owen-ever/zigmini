import { deepStrictEqual, strictEqual, throws, rejects } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWNER, world } from "./agent-tool-permissions.guards.ts";

// Mutation guards for 294 D4 (gateway-owned Aside target carried to the session) and the C1 write-instruction filter.
// Every module is a parameter so the mutation run can use mutated copies of src/ and host/omo-bridge.
export interface Modules {
	readonly targets: typeof import("../../src/agent/aside-targets.ts");
	readonly routes: typeof import("../../src/agent/aside-target-routes.ts");
	readonly held: typeof import("../../host/omo-bridge/agent-aside-tool.ts");
	readonly tabs: typeof import("../../host/omo-bridge/aside-tabs.ts");
	readonly control: typeof import("../../host/omo-bridge/agent-control.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
}
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/aside-targets.ts", anchor: "\tadopt(input: Pick<AsideTarget" },
	{ file: "src/agent/aside-target-routes.ts", anchor: "export function sessionAsideTarget(" },
	{ file: "src/agent/aside-target-routes.ts", anchor: "export function bridgeTabPort(" },
	{ file: "src/agent/aside-target-routes.ts", anchor: "\tboundCall(invocationId: string): BoundAsideCall | null {" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function carriedAsideTarget(" },
	{ file: "host/omo-bridge/agent-aside-tool.ts", anchor: "export function withCarriedTarget(" },
	{ file: "host/omo-bridge/aside-tabs.ts", anchor: "export function parseAsideTabs(" },
	{ file: "host/omo-bridge/aside-tabs.ts", anchor: "export async function listAsideTabs(" },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "export function writeInstructionsAllowed(" },
];
export async function load(_src: string, root: string): Promise<Modules> {
	return {
		targets: await import(join(root, "src/agent/aside-targets.ts")), routes: await import(join(root, "src/agent/aside-target-routes.ts")),
		held: await import(join(root, "host/omo-bridge/agent-aside-tool.ts")), tabs: await import(join(root, "host/omo-bridge/aside-tabs.ts")),
		control: await import(join(root, "host/omo-bridge/agent-control.ts")), store: await import(join(root, "src/store.ts")),
		decisions: await import(join(root, "src/decisions.ts")), tools: await import(join(root, "src/agent/tool-permissions.ts")),
	};
}

const GATEWAY = ["http://127.0.0.1:8700"];
const designate = (m: Modules, registry: InstanceType<Modules["targets"]["AsideTargetRegistry"]>, agentId = "agent-a", incarnation = 1) => {
	const target = registry.designate({ host: "local", account: "u0", targetId: "T1", url: "https://example.com/a?q=1", agentId, incarnation, selectionSeq: 4, gatewayOrigins: GATEWAY });
	if ("refused" in target) throw new Error(target.refused);
	return target;
};
const call = (over: Record<string, unknown> = {}) => ({ agentId: "agent-a", incarnation: 1, toolName: "zgw_aside", operation: "read",
	args: { operation: "read" }, scope: {}, ...over });
const carried = (handle: string, over: Record<string, unknown> = {}) => ({ args: { operation: "read" }, target: { handle, kind: "borrowed", host: "local",
	account: "u0", targetId: "T1", origin: "https://example.com", agentId: "agent-a", incarnation: 1, selectionSeq: 4, ...over } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "D4: the bound tab of an aside call resolves in the gateway registry for the call's own agent incarnation", run: (m) => {
		const registry = new m.targets.AsideTargetRegistry();
		const target = designate(m, registry);
		deepStrictEqual(m.routes.sessionAsideTarget(call({ scope: { targetHandle: target.handle } }), registry), { args: { operation: "read" }, target: {
			handle: target.handle, kind: "borrowed", host: "local", account: "u0", targetId: "T1", origin: "https://example.com", agentId: "agent-a", incarnation: 1, selectionSeq: 4 } });
		deepStrictEqual(m.routes.sessionAsideTarget(call({ scope: { targetHandle: target.handle }, incarnation: 2 }), registry), { unavailable: "unknown_target" });
		registry.suspend(target);
		deepStrictEqual(m.routes.sessionAsideTarget(call({ scope: { targetHandle: target.handle } }), registry), { unavailable: "target_suspended" });
	} },
	{ name: "D4: owned tabs, other tools, a missing handle or no call carry nothing", run: (m) => {
		const registry = new m.targets.AsideTargetRegistry();
		const handle = designate(m, registry).handle;
		strictEqual(m.routes.sessionAsideTarget(call({ operation: "open_owned", scope: { targetHandle: handle } }), registry), null);
		strictEqual(m.routes.sessionAsideTarget(call({ toolName: "read", scope: { targetHandle: handle } }), registry), null);
		strictEqual(m.routes.sessionAsideTarget(call({ scope: { targetHandle: "" } }), registry), null);
		strictEqual(m.routes.sessionAsideTarget(call({ scope: null }), registry), null);
		strictEqual(m.routes.sessionAsideTarget(null, registry), null);
	} },
	{ name: "D4: the session adopts a carried target under its handle and never revives one it suspended", run: (m) => {
		const registry = new m.targets.AsideTargetRegistry();
		const input = carried("ash_x").target as Parameters<typeof registry.adopt>[0];
		const adopted = registry.adopt(input);
		strictEqual(adopted.state, "active");
		strictEqual(adopted.snapshotRevision, null);
		deepStrictEqual(registry.resolve("ash_x", "agent-a", 1), adopted);
		registry.suspend(adopted);
		strictEqual(registry.adopt(input).state, "suspended");
		deepStrictEqual(registry.resolve("ash_x", "agent-a", 1), { refused: "target_suspended" });
	} },
	{ name: "D4: the picker port reads account and tabs from one bridge answer and drops malformed tabs", run: async (m) => {
		const calls: string[] = [];
		let answer: unknown = { account: "u0", tabs: [{ targetId: "T1", url: "https://a.example/", title: "A" }, { targetId: 7, url: "x" }, { targetId: "T2", url: "https://b.example/" }] };
		const port = m.routes.bridgeTabPort(async (type) => { calls.push(type); return answer; });
		strictEqual(await port.account(), "u0");
		deepStrictEqual(await port.listTabs(), [{ targetId: "T1", url: "https://a.example/", title: "A" }, { targetId: "T2", url: "https://b.example/", title: "" }]);
		deepStrictEqual(calls, ["zgw_aside_tabs"]);
		deepStrictEqual(await port.listTabs(), [{ targetId: "T1", url: "https://a.example/", title: "A" }, { targetId: "T2", url: "https://b.example/", title: "" }]);
		strictEqual(calls.length, 2);
		answer = { account: "", tabs: "none" };
		strictEqual(await port.account(), null);
		deepStrictEqual(await port.listTabs(), []);
	} },
	{ name: "D4: a carried target is accepted only well-formed and for this agent; null clears its key", run: (m) => {
		const ok = m.held.carriedAsideTarget(carried("ash_1"), "agent-a");
		strictEqual(ok.key, m.tools.canonicalJson({ operation: "read" }));
		strictEqual(ok.target?.handle, "ash_1");
		strictEqual(ok.target?.selectionSeq, 4);
		deepStrictEqual(m.held.carriedAsideTarget({ args: { operation: "read" }, target: null }, "agent-a"), { key: ok.key, target: null });
		throws(() => m.held.carriedAsideTarget(carried("ash_1"), "agent-b"), /aside_target_agent_mismatch/);
		for (const bad of [carried("x_1"), carried("ash_1", { kind: "other" }), carried("ash_1", { account: "" }), carried("ash_1", { incarnation: 1.5 }),
			carried("ash_1", { targetId: "" }), carried("ash_1", { origin: "" }), carried("ash_1", { agentId: "" }), carried("ash_1", { host: "" }),
			carried("ash_1", { selectionSeq: "4" }), { target: carried("ash_1").target }, null]) throws(() => m.held.carriedAsideTarget(bad, "agent-a"), /aside_target_invalid/);
		strictEqual(m.held.carriedAsideTarget(carried("ash_1", { selectionSeq: null }), "agent-a").target?.selectionSeq, null);
		strictEqual(m.held.carriedAsideTarget(carried("ash_1", { kind: "owned" }), "agent-a").target?.kind, "owned");
		deepStrictEqual(m.held.withCarriedTarget({ operation: "read", targetHandle: "ash_model" }, ok.target!), { operation: "read", targetHandle: "ash_1" });
	} },
	{ name: "D4: the bridge lists tabs only under a confirmed account and refuses a failed or unreadable listing", run: async (m) => {
		const runs: (readonly string[])[] = [];
		const out = (stdout: string, code = 0) => async (_bin: string, argv: readonly string[]) => { runs.push(argv); return { code, stdout }; };
		deepStrictEqual(await m.tabs.listAsideTabs({ bin: "/x", account: async () => null, run: out("") }), { account: null, tabs: [] });
		strictEqual(runs.length, 0);
		const listing = `noise\n\u001b[32m${m.tabs.TABS_PREFIX}[{"targetId":"T9","url":"https://c.example/","title":"C"},{"targetId":"","url":"https://d.example/"}]\u001b[0m\n`;
		deepStrictEqual(await m.tabs.listAsideTabs({ bin: "/x", account: async () => "u2", run: out(listing) }),
			{ account: "u2", tabs: [{ targetId: "T9", url: "https://c.example/", title: "C" }] });
		deepStrictEqual(runs[0]!.slice(0, 3), ["repl", "--account", "u2"]);
		await rejects(m.tabs.listAsideTabs({ bin: "/x", account: async () => "u2", run: out(listing, 1) }), /aside_failed/);
		await rejects(m.tabs.listAsideTabs({ bin: "/x", account: async () => "u2", run: out("no listing") }), /aside_output_invalid/);
		strictEqual(m.tabs.parseAsideTabs(`${m.tabs.TABS_PREFIX}{"targetId":"T"}`), null);
		strictEqual(m.tabs.parseAsideTabs(`${m.tabs.TABS_PREFIX}not json`), null);
	} },
	{ name: "C1: write instructions only for a legacy agent or a managed agent with write or edit granted", run: (m) => {
		strictEqual(m.control.writeInstructionsAllowed({ revision: 0, names: [] }), true);
		strictEqual(m.control.writeInstructionsAllowed({ revision: 1, names: [] }), false);
		strictEqual(m.control.writeInstructionsAllowed({ revision: 2, names: ["read", "zgw_aside"] }), false);
		strictEqual(m.control.writeInstructionsAllowed({ revision: 2, names: ["write"] }), true);
		strictEqual(m.control.writeInstructionsAllowed({ revision: 2, names: ["edit"] }), true);
	} },
	{ name: "D4: the bound call of an invocation carries the stored args, scope and tool, unchanged", run: (m) => {
		const t = world(m);
		try {
			const aside = { sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside", registrationDigest: "a".repeat(64) };
			const req = t.request({ toolKey: aside, operation: "read", args: { operation: "read" }, scope: { kind: "browser_target", targetHandle: "ash_9", origin: "https://example.com" } });
			const answered = t.store.answerAgentToolDecision(req.decisionId, t.allow(req.decisionId, req.proposalDigest) as Parameters<typeof t.store.answerAgentToolDecision>[1], OWNER);
			const invocationId = answered.result!.invocationId!;
			const before = t.db().query<{ args_digest: string }, [string]>("SELECT args_digest FROM agent_tool_invocations WHERE id = ?").get(invocationId)!.args_digest;
			deepStrictEqual(t.store.asideTargets.boundCall(invocationId), { agentId: "agent-a", incarnation: 1, toolName: "zgw_aside", operation: "read",
				args: { operation: "read" }, scope: { kind: "browser_target", targetHandle: "ash_9", origin: "https://example.com" } });
			strictEqual(t.store.asideTargets.boundCall("missing"), null);
			strictEqual(t.db().query<{ args_digest: string }, [string]>("SELECT args_digest FROM agent_tool_invocations WHERE id = ?").get(invocationId)!.args_digest, before);
		} finally { t.cleanup(); }
	} },
];
