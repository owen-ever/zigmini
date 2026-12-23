import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { CollaborationBinding } from "../../src/agent/collaboration-types.ts";
import { consume, request, settle } from "../fixtures/agent-collaboration-store.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { fixture, load, payload, sha } from "./agent-collaboration-artifacts.guards.ts";
export { load };
type Modules = Awaited<ReturnType<typeof load>>;
type World = ReturnType<typeof fixture>;

const COPY_EVENTS = ["agent.collaboration.materializing", "agent.collaboration.materialized", "agent.collaboration.materialize_refused"];

/**
 * G19: `requester` asks A, A commits one result file, and the reply activation of `requester` is claimed with its own binding.
 * `consumed` false leaves that activation claimed but not yet proven consumed.
 */
function delivered(w: World, requester: CollaborationBinding, consumed = true, text = "RESULT_G19") {
	const accepted = w.store.acceptAgentRequest(request(`g19:${requester.convId}`, "A"), requester, w.gate);
	const target = consume(w, accepted.requestId);
	const running = w.store.getAgentRequest(accepted.requestId); ok(running);
	const files = w.artifacts.prepareResult({ requestId: accepted.requestId, expectedRevision: running.revision, files: [payload(text)] }, target);
	settle(w, target);
	const prepared = w.store.getAgentRequest(accepted.requestId); ok(prepared);
	const result = w.store.commitAgentResult({ requestId: accepted.requestId, expectedRevision: prepared.revision, toolCallId: `g19-result:${requester.convId}`,
		outcome: "completed", text: "DONE", artifacts: files.map(file => file.id) }, target, w.gate);
	const queued = w.store.agentActivations(accepted.requestId).find(activation => activation.direction === "reply"); ok(queued);
	const saved = w.store.agentBinding(requester.convId); ok(saved);
	const binding: CollaborationBinding = { ...saved, activationId: queued.id, inputId: queued.inputId };
	w.store.recordAgentBinding(binding);
	const completed = w.store.getAgentRequest(accepted.requestId); ok(completed);
	const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: completed.revision }, binding, w.gate);
	if (consumed) w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	const artifact = result.manifest[0]; ok(artifact);
	return { requestId: accepted.requestId, artifact, binding, activationId: queued.id, producerActivationId: target.activationId!, copyName: `${accepted.requestId.slice(0, 8)}--보고서.txt` };
}
const source = (w: World, agent: string) => join(w.root, agent, "knowledge", "source");
const listed = (w: World, agent: string) => existsSync(source(w, agent)) ? readdirSync(source(w, agent)).sort() : [];
const copyEvents = (w: World, conv: string) => w.store.eventsAfter(conv, 0, -1).filter(event => COPY_EVENTS.includes(event.type));
const refusals = (w: World, conv: string) => w.store.eventsAfter(conv, 0, -1).filter(event => event.type === "agent.collaboration.materialize_refused").map(event => event.data);
function outsideRoot() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "g19-outside-")));
	return { root, [Symbol.dispose]() { removeOwnedTemp(root); } };
}

export const COPY_GUARDS: readonly Guard<Modules>[] = [
	{ name: "G19 a consumed reply puts one Collaboration copy of the sealed result bytes in the receiving agent's knowledge", run(modules) {
		// Given B asked A, A committed one ordinary result file, and B's reply run consumed the reply.
		using w = fixture(modules);
		const d = delivered(w, w.actors[1]!);
		// When the dispatcher materializes that reply.
		const copies = w.artifacts.materializeReply(d.activationId);
		// Then B's knowledge/source holds exactly that copy, with its origin record naming the file.
		strictEqual(copies.length, 1);
		const copy = copies[0]!;
		deepStrictEqual([copy.artifactId, copy.requestId, copy.name, copy.path, copy.origin], [d.artifact.id, d.requestId, d.copyName, `source/${d.copyName}`, "collaboration-copy"]);
		deepStrictEqual(listed(w, "B"), [d.copyName]);
		strictEqual(readFileSync(join(source(w, "B"), d.copyName), "utf8"), "RESULT_G19");
		strictEqual(copy.sha256, sha(Buffer.from("RESULT_G19")));
		const records = w.store.eventsAfter("B", 0, -1).filter(event => event.type === "agent.collaboration.materialized");
		strictEqual(records.length, 1);
		const data = records[0]!.data as Record<string, unknown>;
		strictEqual(data.fileIdentity, modules.core.contentIdentity(lstatSync(join(source(w, "B"), d.copyName), { bigint: true })));
		deepStrictEqual(refusals(w, "B"), []);
		// And the producer A and main get no copy, also when the dispatcher is handed A's own (request) activation of the same result.
		deepStrictEqual(w.artifacts.materializeReply(d.producerActivationId), []);
		deepStrictEqual([listed(w, "A"), copyEvents(w, "A").length, copyEvents(w, "main").length], [[], 0, 0]);
	} },
	{ name: "G19 a repeated delivery returns the first copy and writes nothing, even after the copy was deleted", run(modules) {
		// Given B's reply was materialized once.
		using w = fixture(modules);
		const d = delivered(w, w.actors[1]!);
		const [first] = w.artifacts.materializeReply(d.activationId);
		ok(first);
		// When the same reply is materialized again, then again after the owner deleted the copy.
		const second = w.artifacts.materializeReply(d.activationId);
		rmSync(join(source(w, "B"), d.copyName));
		const third = w.artifacts.materializeReply(d.activationId);
		// Then both repeats return the recorded copy, no second file appears, and nothing is recreated.
		deepStrictEqual(second, [first]);
		deepStrictEqual(third, [first]);
		deepStrictEqual(listed(w, "B"), []);
		deepStrictEqual(copyEvents(w, "B").map(event => event.type), ["agent.collaboration.materializing", "agent.collaboration.materialized"]);
	} },
	{ name: "G19 a name taken by the owner's own file gets a numbered copy and the owner's file stays unchanged", run(modules) {
		// Given B's knowledge/source already holds an owner file with the copy's name.
		using w = fixture(modules);
		const d = delivered(w, w.actors[1]!);
		mkdirSync(source(w, "B"), { recursive: true });
		writeFileSync(join(source(w, "B"), d.copyName), "OWNER FILE");
		// When the reply is materialized.
		const [copy] = w.artifacts.materializeReply(d.activationId);
		// Then the copy takes the next free number and the owner's bytes are untouched.
		ok(copy);
		strictEqual(copy.name, `${d.requestId.slice(0, 8)}--보고서 (2).txt`);
		strictEqual(readFileSync(join(source(w, "B"), d.copyName), "utf8"), "OWNER FILE");
		strictEqual(readFileSync(join(source(w, "B"), copy.name), "utf8"), "RESULT_G19");
		deepStrictEqual(listed(w, "B"), [copy.name, d.copyName].sort());
	} },
	{ name: "G19 a revoked grant creates nothing and records the refusal", run(modules) {
		// Given B's read grant on the result file was revoked before the reply was materialized.
		using w = fixture(modules);
		const d = delivered(w, w.actors[1]!);
		const grant = w.store.agentArtifactGrant(d.artifact.id, "B", d.requestId); ok(grant);
		w.store.revokeAgentArtifactGrant({ requestId: d.requestId, artifactId: d.artifact.id, grantId: grant.grantId, expectedRevision: grant.revision,
			operationId: "g19-revoke", ownerPrincipalRef: "fixture-owner", granteeConv: "B" });
		// When the dispatcher materializes the reply.
		const copies = w.artifacts.materializeReply(d.activationId);
		// Then no file and no claim exist, and the refusal names the grant check.
		deepStrictEqual([copies, listed(w, "B")], [[], []]);
		deepStrictEqual(refusals(w, "B"), [{ requestId: d.requestId, artifactId: d.artifact.id, activationId: d.activationId, code: "artifact_revoked" }]);
		deepStrictEqual(copyEvents(w, "B").map(event => event.type), ["agent.collaboration.materialize_refused"]);
	} },
	{ name: "G19 a scoped document in a result is never copied", run(modules) {
		// Given the committed result file is a scoped document (its lineage carried a scoped input).
		using w = fixture(modules);
		const d = delivered(w, w.actors[1]!);
		w.db.query("UPDATE agent_artifacts SET data=json_set(data,'$.storageClass','scoped_document') WHERE id=?").run(d.artifact.id);
		strictEqual(w.store.agentArtifact(d.artifact.id)?.storageClass, "scoped_document");
		// When the reply is materialized.
		const copies = w.artifacts.materializeReply(d.activationId);
		// Then nothing is written or recorded.
		deepStrictEqual([copies, listed(w, "B"), copyEvents(w, "B").length], [[], [], 0]);
	} },
	{ name: "G19 an unsealed result file and an unconsumed reply create nothing", run(modules) {
		// Given B's reply activation is claimed but its consumption is not proven, and a staged (uncommitted) artifact.
		using w = fixture(modules);
		const d = delivered(w, w.actors[1]!, false);
		// When the dispatcher runs for that activation, and a direct import names the staged file.
		const copies = w.artifacts.materializeReply(d.activationId);
		const other = w.store.acceptAgentRequest(request("g19:staged", "C"), w.actors[3]!, w.gate);
		const target = consume(w, other.requestId);
		const running = w.store.getAgentRequest(other.requestId); ok(running);
		const [staged] = w.artifacts.prepareResult({ requestId: other.requestId, expectedRevision: running.revision, files: [payload("STAGED")] }, target);
		ok(staged);
		throws(() => w.artifacts.importSource({ requestId: other.requestId, artifactId: staged.id, readOperationId: "g19-staged" }, w.actors[3]!), { code: "artifact_unbound" });
		// Then neither creates a file or a record.
		deepStrictEqual([copies, listed(w, "B"), listed(w, "D"), copyEvents(w, "B").length, copyEvents(w, "D").length], [[], [], [], 0, 0]);
	} },
	{ name: "G19 a linked knowledge source folder is refused and nothing is written outside", run(modules) {
		// Given B's knowledge/source is a symlink to a folder outside the agents root.
		using w = fixture(modules);
		using outside = outsideRoot();
		const d = delivered(w, w.actors[1]!);
		mkdirSync(join(w.root, "B", "knowledge"), { recursive: true });
		symlinkSync(outside.root, source(w, "B"));
		// When the reply is materialized.
		const copies = w.artifacts.materializeReply(d.activationId);
		// Then the outside folder stays empty and the refusal is recorded.
		deepStrictEqual([copies, readdirSync(outside.root)], [[], []]);
		const [refusal] = refusals(w, "B") as { code?: string }[];
		ok(refusal?.code === "unsafe_path" || refusal?.code === "invalid_path", `unexpected refusal ${JSON.stringify(refusal)}`);
		deepStrictEqual(w.store.eventsAfter("B", 0, -1).filter(event => event.type === "agent.collaboration.materialized"), []);
	} },
	{ name: "G19 main receiving a result gets no copy and no record", run(modules) {
		// Given main asked A and main's reply activation was consumed.
		using w = fixture(modules);
		const d = delivered(w, w.main);
		// When the dispatcher runs for main's reply.
		const copies = w.artifacts.materializeReply(d.activationId);
		// Then nothing is written for any agent and main has no copy record.
		deepStrictEqual([copies, copyEvents(w, "main").length, readdirSync(w.root).filter(name => name !== ".collaboration")], [[], 0, []]);
	} },
];
