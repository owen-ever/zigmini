import { expect, test } from "bun:test";
import { join } from "node:path";
import * as storage from "../../src/store.ts";
import { agentCollaborationCleanup, type AgentCollaborationCleanupRow } from "../../src/housekeeping/collectors/agent-collaboration.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";
import { GUARDS, load } from "./agent-isolation-t24.guards.ts";

const sealed = (name: string) => ({ sha256: "a".repeat(64), bytes: 4, mediaType: "text/plain", name: `${name}.txt`, sealedName: crypto.randomUUID() });

function finish(w: ReturnType<typeof admissionWorld>, key: string, withResult: boolean) {
	const item = w.enqueue(key);
	w.store.consumeMainInput(w.admit(item), w.entry(item.binding));
	const request = w.store.getAgentRequest(item.request.id)!;
	const [artifact] = w.store.prepareAgentResult({ requestId: request.id, expectedRevision: request.revision, files: [sealed(key)] }, item.binding);
	const prepared = w.store.getAgentRequest(item.request.id)!;
	if (withResult) w.store.recordAgentResultIntent({ requestId: request.id, expectedRevision: prepared.revision, toolCallId: key, outcome: "completed",
		text: "done", artifacts: [artifact!.id] }, item.binding);
	const activation = w.store.getAgentActivation(item.activation.id)!;
	w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: key, ownedInFlight: 0, reconciled: true }, activation.binding!);
	w.store.finalizeAgentActivation(item.activation.id, () => w.gate);
	w.store.appendEvent("target", "turn.completed", {});
	return { item, artifact: artifact! };
}

test("T10 cleanup lists only finished collaboration files that no live grant keeps", () => {
	const w = admissionWorld(storage);
	try {
		const orphan = finish(w, "orphan", false);
		expect(w.store.getAgentRequest(orphan.item.request.id)?.state).toBe("interrupted");
		const kept = finish(w, "kept", true);
		expect(w.store.getAgentRequest(kept.item.request.id)?.state).toBe("completed");
		expect(w.store.agentArtifactGrant(kept.artifact.id, "main", kept.item.request.id)?.revoked).toBe(false);
		expect(w.store.agentArtifactCleanupRows().map(row => row.artifactId)).toEqual([orphan.artifact.id]);
		expect(() => w.store.trashAgentArtifact(kept.artifact.id)).toThrow("artifact_busy");
		expect(w.store.trashAgentArtifact(orphan.artifact.id).state).toBe("trashed");
		expect(w.store.agentArtifactCleanupRows()).toEqual([]);
	} finally { w.close(); }
});

test("T10 cleanup acts only on a still-listed selection and reports a refused move", async () => {
	let rows: AgentCollaborationCleanupRow[] = [{ kind: "artifact", key: "a1", target: "/fixture/a1", identity: "1:2:3", bytes: 4, keep: null }];
	const moved: string[] = [];
	const deps = { list: () => rows, cleanup: async (key: string) => { if (key === "busy") throw new Error("artifact_busy"); moved.push(key); } };
	const [candidate] = await agentCollaborationCleanup.find(deps);
	expect(candidate?.details?.key).toBe("a1");
	expect(agentCollaborationCleanup.confirmation).toBe("operator");
	expect((await agentCollaborationCleanup.judge(candidate!, deps)).kind).toBe("act");
	expect(await agentCollaborationCleanup.act(candidate!, deps)).toEqual({ ok: true, method: "trash" });
	expect(moved).toEqual(["a1"]);
	rows = [];
	expect((await agentCollaborationCleanup.judge(candidate!, deps)).kind).toBe("keep");
	const busy = { ...candidate!, details: { key: "busy", identity: "1:2:3" } };
	expect(await agentCollaborationCleanup.act(busy, deps)).toEqual({ ok: false, method: "trash", error: "artifact_busy" });
});

// Todo 24: lock ownership and the cleanup of unbound and failed collaboration leftovers (test/unit/agent-isolation-t24.guards.ts).
const t24 = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(t24), 60_000);
