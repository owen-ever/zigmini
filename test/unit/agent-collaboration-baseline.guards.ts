import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { EnginePolicy } from "../../src/agent/tool-delivery.ts";
import { COLLABORATION_TOOLS } from "../../host/omo-bridge/agent-collaboration.ts";

// F3 D2: a managed agent calls the collaboration tools without a 294 card (session baseline), while a blocked agent gets
// none and every other tool still needs a grant. The module is a parameter so test/mutation/agent-collaboration-baseline.test.ts
// can run these guards against a mutated copy of src/.

export async function load(src: string) {
	return { delivery: await import(join(src, "agent/tool-delivery.ts")) as typeof import("../../src/agent/tool-delivery.ts") };
}
type Modules = Awaited<ReturnType<typeof load>>;
type Delivery = Modules["delivery"];
type View = Parameters<Delivery["enginePolicy"]>[0];
type Grant = Parameters<Delivery["enginePolicy"]>[1][number];

const view = (over: Partial<View> = {}): View => ({ agentId: "agent-b", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 2, policyRevision: 3, ...over });
const ASIDE = { sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside", registrationDigest: "d".repeat(64) } as const;
const asideGrant: Grant = { id: "g1", agentId: "agent-b", incarnation: 1, authorityEpoch: 2, toolKey: ASIDE, operations: ["open_owned"], state: "active", revision: 1,
	resources: ["https://example.com"] };

/** The policy the gateway sends the engine for this view and grants (engineCommands adds the session baseline). */
async function pushed(m: Modules, access: View, grants: readonly Grant[]) {
	const sent: EnginePolicy[] = [];
	const engine = m.delivery.engineCommands(async (type, params) => {
		if (type === "zgw.agent_tool_policy") sent.push(params.policy as EnginePolicy);
		return { revision: 3 };
	});
	await engine.policy(m.delivery.enginePolicy(access, grants));
	strictEqual(sent.length, 1);
	return sent[0]!;
}
/** The agent-tool-authority patch starts a call only when a grant names its tool (policyGrantMatches); otherwise it holds a card. */
const starts = (policy: { grants: readonly { toolName: string }[] }, toolName: string) => policy.grants.some((grant) => grant.toolName === toolName);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "F3-D2: every collaboration tool the extension registers is in the session baseline, so a managed agent with no grant runs it without a card", run: async (m) => {
		deepStrictEqual([...COLLABORATION_TOOLS].sort(), ["zgw_agent_cancel", "zgw_agent_files", "zgw_agent_request", "zgw_agent_requests", "zgw_agent_result"]);
		const policy = await pushed(m, view(), []);
		strictEqual(policy.missing, "hold");
		for (const tool of COLLABORATION_TOOLS) {
			strictEqual(m.delivery.SESSION_BASELINE_TOOLS.includes(tool), true, tool);
			strictEqual(starts(policy, tool), true, tool);
			// No owner or operation: the engine matches an extension tool by name only.
			deepStrictEqual(policy.grants.filter((grant) => grant.toolName === tool), [{ toolName: tool, resources: [] }], tool);
		}
	} },
	{ name: "F3-D2: a blocked agent (missing deny) gets no collaboration tool and no other baseline tool", run: async (m) => {
		deepStrictEqual(await pushed(m, view({ accessState: "blocked" }), [asideGrant]), { revision: 3, grants: [], missing: "deny" });
		const denied = { revision: 5, grants: [], missing: "deny" } as const;
		deepStrictEqual(m.delivery.withSessionBaseline(denied), { revision: 5, grants: [], missing: "deny" });
		for (const tool of COLLABORATION_TOOLS) strictEqual(starts(m.delivery.withSessionBaseline(denied), tool), false, tool);
	} },
	{ name: "F3-D2: a non-collaboration tool still needs a grant: the baseline is exactly ask, attachment read, the collaboration and the permission tools", run: async (m) => {
		deepStrictEqual([...m.delivery.SESSION_BASELINE_TOOLS].sort(),
			["ask_user_question", "zgw_attachment_read", ...COLLABORATION_TOOLS, "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"].sort());
		const policy = await pushed(m, view(), []);
		for (const tool of ["zgw_aside", "edit", "write", "bash", "webfetch", "zgw_agent_history_search", "zgw_work_report", "task"]) strictEqual(starts(policy, tool), false, tool);
		// The baseline is never exposed as a granted schema, and the recipient check still needs the recipient's own grant.
		deepStrictEqual(m.delivery.grantedToolNames(m.delivery.enginePolicy(view(), [])), []);
		deepStrictEqual(m.delivery.authorizeRecipientTool(view(), [], { recipientAgentId: "agent-b", toolKey: ASIDE, operation: "open_owned", authorityEpoch: 2 }),
			{ decision: "deny", reason: "no_recipient_grant" });
	} },
	{ name: "F3-D2: the baseline is appended after the agent's own grants and leaves them unchanged", run: async (m) => {
		const policy = await pushed(m, view(), [asideGrant]);
		deepStrictEqual(policy.grants[0], { toolName: "zgw_aside", resources: ["https://example.com"] });
		deepStrictEqual(policy.grants.slice(1).map((grant) => grant.toolName), [...m.delivery.SESSION_BASELINE_TOOLS]);
		strictEqual(policy.grants.length, 1 + m.delivery.SESSION_BASELINE_TOOLS.length);
	} },
];

/** Hand-written regressions of the baseline the guards must kill; the mutation suite samples them with a fresh seed. */
export const BASELINE_MUTANTS: readonly { readonly id: string; readonly anchor: string; readonly remove: string; readonly replace: string }[] = [
	{ id: "baseline-drops-collaboration", anchor: "export const SESSION_BASELINE_TOOLS", remove: ', "zgw_agent_request", "zgw_agent_result", "zgw_agent_requests", "zgw_agent_cancel", "zgw_agent_files"', replace: "" },
	{ id: "baseline-drops-result", anchor: "export const SESSION_BASELINE_TOOLS", remove: '"zgw_agent_result", ', replace: "" },
	{ id: "baseline-drops-cancel", anchor: "export const SESSION_BASELINE_TOOLS", remove: '"zgw_agent_cancel", ', replace: "" },
	{ id: "baseline-drops-files", anchor: "export const SESSION_BASELINE_TOOLS", remove: ', "zgw_agent_files"', replace: "" },
	{ id: "baseline-adds-aside", anchor: "export const SESSION_BASELINE_TOOLS", remove: '"zgw_agent_files",', replace: '"zgw_agent_files", "zgw_aside",' },
	{ id: "blocked-gets-baseline", anchor: 'if (policy.missing === "deny" && !legacy) return rest;', remove: 'policy.missing === "deny" && !legacy', replace: 'policy.missing === "deny" && !legacy && policy.grants.length > 0' },
	{ id: "baseline-drops-own-grants", anchor: "grants: [...policy.grants, ...[...legacy ?? [], ...SESSION_BASELINE_TOOLS]", remove: "...policy.grants, ", replace: "" },
	{ id: "baseline-names-owner", anchor: "grants: [...policy.grants, ...[...legacy ?? [], ...SESSION_BASELINE_TOOLS]", remove: "({ toolName, resources: [] })", replace: '({ toolName, owner: "gateway", resources: [] })' },
];
