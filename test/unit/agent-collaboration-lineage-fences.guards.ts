import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import type { Guard } from "../fixtures/mutation.ts";
import { world } from "../fixtures/agent-collaboration-store.ts";
import { priorResult, parent, beginRead, prepare, hold } from "../fixtures/agent-collaboration-lineage.ts";
import { load } from "./agent-collaboration-lineage.guards.ts";
export { load };
type Modules = Awaited<ReturnType<typeof load>>;

export const FENCES: readonly Guard<Modules>[] = [
	{ name: "freeze wins against a previously started raw release", run({ storage }) {
		// Given an actual reader which has not released and a new result freeze.
		const w = world(storage);
		try {
			const old = priorResult(w);
			const p = parent(w);
			const reader = beginRead(w, p.binding, old.artifact);
			const files = prepare(w, p.binding, p.id);
			// When the previously started read attempts its final content claim.
			throws(() => w.store.claimAgentArtifactReadRelease(reader.readId, p.binding, w.gate), { code: "request_blocked" });
			// Then no late input can change the frozen ordinary manifest.
			strictEqual(files[0]?.storageClass, "source_copy");
			deepStrictEqual(files[0]?.provenance.inputArtifactIds, []);
			strictEqual(w.store.eventsAfter("A", 0, -1).filter(event => event.type === "agent.collaboration.release").length, 0);
			w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
		} finally { w.close(); }
	} },
	{ name: "freeze prevents late held content from reopening result preparation", run({ storage }) {
		// Given a reader started before the result was frozen.
		const w = world(storage);
		try {
			const old = priorResult(w);
			const p = parent(w);
			const reader = beginRead(w, p.binding, old.artifact);
			prepare(w, p.binding, p.id);
			const activation = p.binding.activationId === null ? null : w.store.getAgentActivation(p.binding.activationId); ok(activation);
			// When its delayed scanner tries to create a held continuation.
			throws(() => w.store.createArtifactSecurityHold({ readOperationId: reader.readId, originInputSeq: activation.inputSeq,
				ownerPrincipalRef: "fixture-owner", readArguments: { requestId: old.result.requestId, artifactId: old.artifact.id, view: "text" },
				representation: { sha256: "b".repeat(64), revision: 1, view: "text", range: { start: 0, end: 10 }, coverageDigest: "coverage", scanRevision: "scan" },
			}, p.binding, w.gate), { code: "request_blocked" });
			// Then the frozen state is not rewritten as waiting_owner and there is no hold/release.
			strictEqual(w.store.getAgentRequest(p.id)?.state, "result_preparing");
			strictEqual(w.db.query<{ n: number }, []>("SELECT count(*) n FROM security_holds").get()?.n, 0);
			w.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
		} finally { w.close(); }
	} },
	{ name: "open held read prevents prepare before exact release instead of fabricating a race", run({ storage }) {
		// Given an allowed but unreleased hold linked to the running parent.
		const w = world(storage);
		try {
			const old = priorResult(w);
			const p = parent(w);
			const h = hold(w, p.binding, old.artifact);
			// When publication tries to overtake the held dependency.
			throws(() => prepare(w, p.binding, p.id), { code: "result_conflict" });
			// Then no frozen manifest exists; the exact held release remains the next legal action.
			strictEqual(w.store.getAgentRequest(p.id)?.state, "waiting_owner");
			const released = w.store.claimArtifactRelease({ holdId: h.saved.id, expectedRevision: h.review.revision, representation: h.representation }, p.binding, w.gate);
			strictEqual(released.artifactId, old.artifact.id);
		} finally { w.close(); }
	} },
];
