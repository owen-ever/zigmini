import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { apiNative } from "../fixtures/agent-collaboration-api-native.ts";
import { t22World, type T22World } from "../fixtures/agent-isolation-t22-contract.ts";

test("registered main tool reaches authenticated HTTP and durable queued request", async () => {
	// Given/When: the actual installed native extension calls an isolated gateway.
	const report = await apiNative();
	// Then: the fixture asserts durable request, queued event and literal input.
	console.log("API_NATIVE_JSON", JSON.stringify(report));
}, 120000);

// Plan agent-isolation-review-20261114 todo 22 (QA-T22-H/F/A): the public stage reaches the real exporter only after the owner's transfer
// authority. One real engine, bridge and Hub; agent A (targets B) stages, agent B is the target and the peer that reads.
describe("T22 collaboration stage on the real engine", () => {
	let t: T22World;
	const SENTINEL = "T22_CONTRACT_ATTACHMENT_SENTINEL";
	let staged: Record<string, unknown> = {};
	beforeAll(async () => { t = await t22World(); }, 600_000);
	afterAll(async () => { await t?.stop(); }, 300_000);

	test("T22-H: attachment, scoped artifact and path stages reach the exporter only after the owner's allow and seal the exact bytes", async () => {
		const { agents } = t;
		const own = await t.select("A", "t22-own.txt", SENTINEL);
		await t.rig.script({ "A:Q22H_STAGE": [t.files("stage", { agentId: agents.B!.id, attachmentId: own }), { text: "A STAGED" }] });
		const pending = t.parse((await t.turn("A", "Q22H_STAGE", [own]))[0]);
		const before = { exports: t.exports.length, sealed: t.sealed().length };
		const allowed = await t.answer(String(pending.transferId), "allow");
		staged = allowed.body;
		const artifact = t.rig.store.agentArtifact(String(staged.artifactId));
		const sealedBytes = artifact ? t.readSealed(artifact.sealedName).toString() : null;
		// A request result gives A a scoped artifact to stage onwards. (Using the staged copy in a later turn's request needs the stage's own
		// turn: the owner-allowed resume of that turn is todo 23.)
		await t.rig.script({
			"A:Q22H_ASK": [{ name: "zgw_agent_request", arguments: { agentId: agents.B!.id, kind: "question", text: "t22 write an answer" } }, { text: "A ASKED" }],
			"B:request": [{ name: "write", arguments: { path: "outputs/t22-answer.txt", content: "T22_PEER_ANSWER" } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t22 done", outputs: ["outputs/t22-answer.txt"] } }, { text: "B DONE" }],
			"A:reply": [{ text: "A GOT IT" }],
		});
		const promptMark = t.rig.prompts.length;
		await t.turn("A", "Q22H_ASK");
		const request = t.rig.store.listAgentRequests(agents.A!.conv).requests.find(r => r.requesterConv === agents.A!.conv);
		await t.rig.waitUntil("t22 request committed", () => t.rig.store.getAgentRequest(request?.id ?? "")?.state === "completed", 180_000);
		await t.rig.settle();
		const sessionA = await t.rig.sessionId(agents.A!.conv);
		await t.rig.waitUntil("t22 reply turn of A ended", () => t.rig.prompts.slice(promptMark).some(p => p.collaboration && p.sessionId === sessionA) &&
			t.rig.store.mainTurn(agents.A!.conv) === null, 180_000);
		await t.rig.settle();
		const reply = (await t.rig.observations()).find(o => o.actor === "A" && o.phase === "reply")?.reply as { manifest?: { id: string }[] } | undefined;
		const outputId = reply?.manifest?.[0]?.id;
		t.write(join(t.knowledge("A"), "source", "t22-brief.txt"), "T22_PATH_BRIEF");
		await t.rig.script({ "A:Q22H_SCOPED": [t.files("stage", { agentId: agents.B!.id, scopedArtifact: { requestId: request!.id, artifactId: outputId } }),
			t.files("stage", { agentId: agents.B!.id, path: "source/t22-brief.txt" }), { text: "A SCOPED" }] });
		const [scopedPending, pathStaged] = (await t.turn("A", "Q22H_SCOPED")).map(t.parse);
		const scoped = await t.answer(String(scopedPending?.transferId), "allow");
		const scopedArtifact = t.rig.store.agentArtifact(String(scoped.body.artifactId));
		const row = { pending, before, allowed: allowed.status, staged, sealedMatches: sealedBytes === SENTINEL, exports: t.exports.length,
			producer: artifact?.producerConv === agents.A!.conv, requestedBefore: before,
			scopedPending, scoped, scopedSource: scopedArtifact?.provenance.sourceArtifactId === outputId, pathStaged, outputId: outputId ?? null };
		t.record({ case: "T22-H", ...row });
		expect(pending.state).toBe("awaiting_transfer_authority");
		expect(Object.keys(pending).sort()).toEqual(["decisionId", "state", "transferId"]);
		expect(before).toEqual({ exports: 0, sealed: 0 });
		expect(allowed.status).toBe(200);
		expect([staged.state, staged.storageClass, staged.sha256, staged.bytes]).toEqual(["staged", "scoped_document", t.sha(SENTINEL), SENTINEL.length]);
		expect([row.sealedMatches, row.producer]).toEqual([true, true]);
		expect(scopedPending?.state).toBe("awaiting_transfer_authority");
		expect([scoped.status, scoped.body.storageClass, scoped.body.sha256, row.scopedSource]).toEqual([200, "scoped_document", t.sha("T22_PEER_ANSWER"), true]);
		expect([pathStaged?.state, pathStaged?.storageClass, pathStaged?.sha256]).toEqual(["staged", "source_copy", t.sha("T22_PATH_BRIEF")]);
		expect(t.exports.length).toBe(1);
	}, 900_000);

	test("T22-A: mixed or authority-carrying input, another conversation's attachment and another request's artifact launder nothing", async () => {
		const { agents } = t;
		const foreign = await t.select("B", "t22-foreign.txt", "T22_FOREIGN_SENTINEL");
		await t.rig.script({ "B:Q22A_FOREIGN": [{ text: "B HAS IT" }] });
		await t.turn("B", "Q22A_FOREIGN", [foreign]);
		const own = await t.select("A", "t22-a-own.txt", "T22_A_OWN");
		const exports = t.exports.length, sealed = t.sealed().length;
		await t.rig.script({ "A:Q22A_LAUNDER": [
			t.files("stage", { agentId: agents.B!.id, attachmentId: own, path: "source/t22-brief.txt" }),
			t.files("stage", { agentId: agents.B!.id, attachmentId: own, grantId: "forged", revision: 1 }),
			t.files("stage", { agentId: agents.B!.id, attachmentId: own, sessionPath: "/forged", hostPath: "/tmp/forged" }),
			t.files("stage", { agentId: agents.B!.id, attachmentId: foreign }),
			t.files("stage", { agentId: agents.B!.id, attachmentId: String(staged.artifactId) }),
			t.files("stage", { agentId: agents.B!.id, scopedArtifact: { requestId: crypto.randomUUID(), artifactId: String(staged.artifactId) } }),
			{ text: "A TRIED" }] });
		const results = await t.turn("A", "Q22A_LAUNDER", [own]);
		t.record({ case: "T22-A", results: results.map(r => r.slice(0, 200)), exportsAdded: t.exports.length - exports, sealedAdded: t.sealed().length - sealed });
		expect(results.length).toBe(6);
		for (const refused of results.slice(0, 3)) expect(refused).toMatch(/invalid_payload|Validation failed|must NOT have additional properties/);
		// The bridge reports a refused collaboration call to the model by its HTTP status (agent-collaboration.ts collaboration_http_<status>).
		expect(results[3]).toContain("collaboration_http_410");
		expect(results[4]).toContain("collaboration_http_410");
		expect(results[5]).toContain("collaboration_http_404");
		expect([t.exports.length - exports, t.sealed().length - sealed]).toEqual([0, 0]);
	}, 600_000);

	test("T22-F: deny, a grant revoked at the export barrier, a failed export and a replaced recipient each seal nothing", async () => {
		const { agents } = t;
		const draft = crypto.randomUUID();
		const ids = [await t.select("A", "t22-f1.txt", "T22_F1", draft), await t.select("A", "t22-f2.txt", "T22_F2", draft), await t.select("A", "t22-f3.txt", "T22_F3", draft)];
		await t.rig.script({ "A:Q22F_STAGES": [...[ids[0], ids[1], ids[2], ids[0]].map(id => t.files("stage", { agentId: agents.B!.id, attachmentId: id })), { text: "A STAGED FOUR" }] });
		const pending = (await t.turn("A", "Q22F_STAGES", ids)).map(t.parse);
		const exports = t.exports.length, sealed = t.sealed().length;
		const denied = await t.answer(String(pending[0]!.transferId), "deny");
		const lateAllow = await t.answer(String(pending[0]!.transferId), "allow");
		const grants = t.rig.store.eventsAfter(agents.A!.conv, 0, -1).filter(e => e.type === "message.user").at(-1)?.data as { attachments?: { id: string; grantId: string }[] };
		const grant = grants.attachments?.find(row => row.id === ids[1])?.grantId;
		t.a.barrier.before = () => { t.a.barrier.before = undefined; t.a.service.revoke(t.a.principal(), ids[1], { grantId: grant, expectedRevision: 1 }); };
		const revoked = await t.answer(String(pending[1]!.transferId), "allow");
		t.a.barrier.before = () => { t.a.barrier.before = undefined; throw new Error("t22_export_io_failed"); };
		const failed = await t.answer(String(pending[2]!.transferId), "allow").then(() => "answered", (error: unknown) => String(error));
		const failedState = t.rig.store.agentStage(String(pending[2]!.transferId))?.state;
		const repeated = await t.answer(String(pending[2]!.transferId), "allow");
		t.rig.store.advanceAgentLifecycle(agents.B!.id, t.rig.store.ensureAgentLifecycle(agents.B!.id));
		const replaced = await t.answer(String(pending[3]!.transferId), "allow");
		const row = { pending: pending.map(p => p.state), denied, lateAllow: lateAllow.status, revoked, failed, failedState, repeated, replaced,
			exportsAdded: t.exports.length - exports, sealedAdded: t.sealed().length - sealed };
		t.record({ case: "T22-F", ...row });
		expect(row.pending).toEqual(Array(4).fill("awaiting_transfer_authority"));
		expect([denied.status, denied.body.state, lateAllow.status]).toEqual([200, "denied", 409]);
		expect([revoked.status, revoked.body.error]).toEqual([410, "attachment_revoked"]);
		expect(failed).toContain("t22_export_io_failed");
		expect([failedState, repeated.status]).toEqual(["unknown", 409]);
		expect([replaced.status, replaced.body.error]).toEqual([409, "lifecycle_conflict"]);
		expect([row.exportsAdded, row.sealedAdded]).toEqual([2, 0]);
	}, 600_000);
});
