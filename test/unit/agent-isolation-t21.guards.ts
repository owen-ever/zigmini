import { ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { load as loadApi, world as apiWorld, type Modules } from "../fixtures/attachments/api/world.ts";

// Guards for plan agent-isolation-review-20261114 todo 21: an agent recipient's Send-bound attachment grant is admitted and released
// only under the agent's current 294 access state and authority epoch (src/attachments/service.ts current, store.ts modelAccess).
// They drive the real Store, AttachmentService and attachment HTTP routes in process; the real engine, bridge and Hub are covered by
// attachment-engine.contract.inproc.ts (T21-F, T21-A) and attachment-flow.contract.test.ts (T21-authority).

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/attachments/service.ts", anchor: "const ownerActive = this.ownerActive(scope.ownerPrincipal);", lines: 5 },
	{ file: "src/attachments/store.ts", anchor: "private modelAccess(current: AttachmentCurrent" },
];

export const load = (src: string): Promise<Modules> => loadApi(src);

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
type World = ReturnType<typeof apiWorld>;
const DRAFTS = ["21212121-0000-4000-8000-000000000001", "21212121-0000-4000-8000-000000000002", "21212121-0000-4000-8000-000000000003"];

async function withWorld(m: Modules, run: (w: World) => Promise<void>): Promise<void> {
	const w = apiWorld(m);
	try { await run(w); } finally { w.close(); }
}
async function sent(w: World, agentId: string, name: string, text: string, draft = DRAFTS[0]!) {
	if (!w.store.getConversation(`conv-${agentId}`)) w.store.createConversation(`conv-${agentId}`, "agent", agentId);
	const selected = await w.select(name, text, draft, `conv-${agentId}`);
	const accepted = await w.send({ convId: `conv-${agentId}`, attachments: [selected.attachmentId] });
	return { id: selected.attachmentId as string, grantId: accepted.attachments[0].grantId as string };
}
async function readText(w: World, bound: ReturnType<World["bind"]>, id: string): Promise<{ status: number; body: string }> {
	const { response } = await w.read(bound, { attachmentId: id, view: "text" });
	return { status: response.status, body: await response.text() };
}
const revokeAll = (w: World, agentId: string) => w.store.toolPermissions.revokeAll(agentId,
	{ operationId: crypto.randomUUID(), expectedPolicyRevision: w.store.toolPermissions.policyGrants(agentId).view.policyRevision }, OWNER);
/** The owner's own add from the agent editor: like an inbox allow it reopens access, at the epoch revoke-all raised. */
function reopen(w: World, agentId: string): void {
	const read = w.store.toolPermissions.catalog(agentId).tools.find((tool: { toolName: string }) => tool.toolName === "read");
	ok(read, "the catalog has no read tool");
	w.store.toolPermissions.ownerGrant(agentId, { operationId: crypto.randomUUID(), toolName: "read", operations: read.operations }, OWNER);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T21-H: the agent reads its own Send-bound attachment with no persistent grant, and main keeps reading without a 294 ledger", run: (m) => withWorld(m, async (w) => {
		const own = await sent(w, "t21h", "own.txt", "T21_GUARD_OWN");
		const read = await readText(w, w.bind("agent", "conv-t21h", "t21h"), own.id);
		strictEqual(read.status, 200, read.body);
		ok(read.body.includes("T21_GUARD_OWN"));
		strictEqual(w.store.toolPermissions.list("t21h", null).items.length, 0, "a Send-bound read created a persistent grant");
		const main = await w.select("main.txt", "T21_GUARD_MAIN", DRAFTS[1]);
		await w.send({ attachments: [main.attachmentId] });
		const mainRead = await readText(w, w.bind(), main.attachmentId);
		strictEqual(mainRead.status, 200, mainRead.body);
		ok(mainRead.body.includes("T21_GUARD_MAIN"));
	}) },
	{ name: "T21-F: a revoke-all committed at the release barrier releases no bytes", run: (m) => withWorld(m, async (w) => {
		const own = await sent(w, "t21r", "revoked.txt", "T21_GUARD_REVOKED");
		const bound = w.bind("agent", "conv-t21r", "t21r");
		w.barrier.before = () => { w.barrier.before = undefined; revokeAll(w, "t21r"); };
		const read = await readText(w, bound, own.id);
		strictEqual(read.status, 403, read.body);
		ok(read.body.includes("agent_access_blocked") && !read.body.includes("T21_GUARD_REVOKED"), read.body);
	}) },
	{ name: "T21-F: after revoke-all and a reopen the old grant stays closed, and only a new Send at the new epoch is read", run: (m) => withWorld(m, async (w) => {
		const old = await sent(w, "t21e", "old.txt", "T21_GUARD_OLD");
		revokeAll(w, "t21e");
		reopen(w, "t21e");
		const bound = w.bind("agent", "conv-t21e", "t21e");
		const stale = await readText(w, bound, old.id);
		strictEqual(stale.status, 409, stale.body);
		ok(stale.body.includes("authority_epoch_mismatch") && !stale.body.includes("T21_GUARD_OLD"), stale.body);
		const fresh = await sent(w, "t21e", "new.txt", "T21_GUARD_NEW", DRAFTS[1]);
		const read = await readText(w, bound, fresh.id);
		strictEqual(read.status, 200, read.body);
		ok(read.body.includes("T21_GUARD_NEW"));
	}) },
	{ name: "T21-F: a new Send to a blocked agent is refused and stores no message", run: (m) => withWorld(m, async (w) => {
		await sent(w, "t21b", "first.txt", "T21_GUARD_FIRST");
		revokeAll(w, "t21b");
		const before = w.store.lastSeq("conv-t21b", "message.user");
		const selected = await w.select("blocked.txt", "T21_GUARD_BLOCKED", DRAFTS[1], "conv-t21b");
		await rejects(w.send({ convId: "conv-t21b", attachments: [selected.attachmentId] }), (error: Error & { code?: string }) => error.code === "agent_access_blocked");
		strictEqual(w.store.lastSeq("conv-t21b", "message.user"), before, "a refused Send stored a message");
	}) },
	{ name: "T21-F: a malformed authority view is a provider fault, policy revision 0 is the first valid revision", run: (m) => withWorld(m, async (w) => {
		const own = await sent(w, "t21v", "view.txt", "T21_GUARD_VIEW");
		const eligible = (authority: { epoch: number; accessState: "open" | "blocked"; policyRevision: number }) => {
			const gate = { ...w.service.gate, current: (tx: unknown, scope: unknown) => ({ ...w.service.gate.current(tx, scope), authority }) };
			try { return w.store.attachments.activeGrant(own.id, "conv-t21v", { kind: "agent", id: "t21v" }, gate).attachmentId as string; }
			catch (error) { return (error as { code?: string }).code; }
		};
		strictEqual(eligible({ epoch: 1, accessState: "open", policyRevision: 0 }), own.id);
		for (const bad of [{ epoch: 0, policyRevision: 0 }, { epoch: 1, policyRevision: -1 }, { epoch: 1, policyRevision: 1.5 }]) {
			strictEqual(eligible({ ...bad, accessState: "open" }), "attachment_provider_invalid", JSON.stringify(bad));
		}
	}) },
	{ name: "T21-F: the selected-attachment export of a blocked agent gives no bytes; open, it does", run: (m) => withWorld(m, async (w) => {
		const own = await sent(w, "t21x", "export.txt", "T21_GUARD_EXPORT");
		const exportOnce = () => w.service.exportSelectedAttachment({ source: { convId: "conv-t21x", recipient: { kind: "agent", id: "t21x" } }, attachmentId: own.id,
			targetAgentId: "t21y", operationKey: crypto.randomUUID() });
		const open = await exportOnce();
		strictEqual(Buffer.from(open.bytes).toString(), "T21_GUARD_EXPORT");
		revokeAll(w, "t21x");
		await rejects(exportOnce(), (error: Error & { code?: string }) => error.code === "agent_access_blocked");
	}) },
];
