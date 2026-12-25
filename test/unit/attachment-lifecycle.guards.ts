import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DRAFT, ORIGIN, sha, world, type Modules } from "../fixtures/attachments/api/world.ts";
import { storeDeviceStatus } from "../fixtures/device-status.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const lifecycleModules = async (src: string): Promise<Modules & Record<string, any>> => ({
	...await (await import("../fixtures/attachments/api/world.ts")).load(src),
	...await import(join(src, "housekeeping/engine.ts")), ...await import(join(src, "housekeeping/registry.ts")),
	...await import(join(src, "housekeeping/collectors/attachment-cleanup.ts")),
});
type W = ReturnType<typeof world> & { opened: any[] };
type M = Awaited<ReturnType<typeof lifecycleModules>>;
const refused = (expected: string) => (error: Error & { code?: string }) => { assert.equal(error.code, expected); return true; };
const barrier = () => { let open = () => {}; const opened = new Promise<void>(resolve => { open = resolve; }); return { opened, open }; };
const uuid = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dir = (w: W, id: string) => join(w.root, "attachments", id);
const q = (w: W, sql: string, ...args: unknown[]) => w.store["db"].query(sql).get(...args);
const count = (w: W, type: string) => q(w, "SELECT count(*) n FROM events WHERE type=?", type).n as number;

function fakeTrash(w: W) {
	const state = { calls: [] as string[], fail: false, service: w.service as any };
	const fn = async (path: string) => {
		state.calls.push(path);
		if (state.fail) return { ok: false, method: "trash", error: "fixture_refused" };
		renameSync(path, join(w.root, `fake-trash-${state.calls.length}`));
		return { ok: true, method: "trash" };
	};
	state.service.o.trash = fn;
	return state;
}
/** A second process over the same files: new Store, new service and no surviving worker. */
function restart(w: W, trash?: unknown) {
	w.store.close?.();
	const store = new w.modules.Store(join(w.root, "data"));
	const service = new w.modules.AttachmentService({ store, runtimeHome: w.root, selector: null, helper: null, bindings: new w.modules.ManagedBindings(store),
		emit: () => {}, agentExists: () => true, ...(trash ? { trash } : {}) });
	w.opened.push(store);
	return { store, service };
}
const scenario = (name: string, run: (w: W, m: M) => Promise<void>) => ({ name, run: async (m: M) => {
	const w = Object.assign(world(m), { opened: [] as any[] });
	try { await run(w, m); } finally { for (const store of w.opened) store.close?.(); w.close(); }
} });
/** The real picker flow, but it returns as soon as the worker has been started. */
async function begin(w: W, name: string, body = "hello", convId = "main", draftId = DRAFT) {
	writeFileSync(join(w.selector.host, name), body);
	const picker: any = await (await w.web("/api/host-file-pickers", { body: { convId, draftId } })).json();
	const listed: any = await (await w.web(`/api/host-file-pickers/${picker.pickerId}/list`, { body: { directoryToken: picker.currentDirectoryToken } })).json();
	const entry = listed.entries.find((row: any) => row.name === name);
	const selected = await w.web(`/api/host-file-pickers/${picker.pickerId}/select`, { body: { entryToken: entry.entryToken, operationId: crypto.randomUUID() } });
	return { selected, picker, entry };
}
/** Holds the worker after it wrote the original, the point where a discard loses only through the CAS. */
function holdSeal(w: W) {
	const entered = barrier(), release = barrier(), port = w.selector.port as any, seal = port.seal;
	port.seal = async (...args: any[]) => { const out = await seal(...args); entered.open(); await release.opened; return out; };
	return { entered: entered.opened, release: release.open };
}
async function bound(w: W, name = "a.txt", body = "BODY", submissionId?: string) {
	const { attachmentId } = await w.select(name, body);
	const sent = await w.send({ attachments: [attachmentId], ...(submissionId ? { submissionId } : {}) });
	return { attachmentId, sent, grantId: sent.attachments[0].grantId as string };
}
const revoke = (w: W, b: Awaited<ReturnType<typeof bound>>) => w.service.revoke(w.principal(), b.attachmentId, { grantId: b.grantId, expectedRevision: 1 });
const cleanup = (w: W, id: string) => w.web(`/api/attachments/${id}/cleanup`, { body: { reason: "owner_cleanup" } });
const stagingScope = (owner = "web:quota") => ({ ownerPrincipal: owner, draftId: DRAFT, convId: "main", convEpoch: 1, recipient: { kind: "main", id: "main", epoch: 1 } });
const stage = (w: W, n: number, bytes: number, owner?: string) => w.store.attachments.select({ scope: stagingScope(owner), operationId: uuid(n), entryIdentity: { n }, sourceIdentity: { n },
	name: `${n}.txt`, format: "txt", bytes, jobGeneration: crypto.randomUUID() }, w.service.gate);
function device(w: W) {
	w.store.addDevice({ id: "dev-1", name: "phone", model: null, secretHash: "hash", code: "123456", encrypted: false, replaces: null, now: Date.now() });
	return w.store.getDevice("dev-1");
}
function agentConversation(w: W, id = "agent-conv", agentId = "a1") { w.store.createConversation(id, "agent", agentId); return { id, agentId }; }
function hubFor(w: W, order: string[]) {
	const { Hub, DialogGate } = w.modules;
	const omo = { command: async (type: string) => { order.push(type); return type === "open_session" ? { sessionId: "rpc", state: { sessionId: "durable" } } : {}; }, send() {} };
	const hub = new Hub(w.store, new DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents: w.service }, () => {});
	hub.attachOmo(omo);
	hub.onOmoStatus("ready");
	return hub;
}
async function agentGrant(w: W) {
	const conv = agentConversation(w);
	const { attachmentId } = await w.select("a.txt", "BODY", DRAFT, conv.id);
	const sent = await w.send({ convId: conv.id, attachments: [attachmentId] });
	w.store.appendEvent(conv.id, "main.user.dispatched", { message_seq: sent.messageSeq });
	return { ...conv, attachmentId, grantId: sent.attachments[0].grantId as string };
}
const grantRow = (w: W, id: string) => q(w, "SELECT revoked_at FROM attachment_grants WHERE id=?", id);
const uncertainInput = (w: W, seq: number) => w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: seq } });

export const GUARDS = [
	scenario("Q05 a worker that finished sealing after a discard cannot resurrect the record", async w => {
		const hold = holdSeal(w);
		const { selected } = await begin(w, "a.txt");
		const { attachmentId } = await selected.json() as any;
		await hold.entered;
		w.service.discard(w.principal(), attachmentId, { expectedRevision: 1 });
		hold.release();
		await w.service.whenSettled(attachmentId);
		assert.equal(w.service.status(w.principal(), attachmentId).state, "discarded");
	}),
	scenario("Q05 the staging count quota refuses without deleting and a discard frees it at once", async w => {
		const jobs = Array.from({ length: 16 }, (_, n) => stage(w, n + 1, 10));
		assert.throws(() => stage(w, 17, 10), (error: any) => error.code === "staging_quota_exceeded" && error.status === 429);
		assert.equal(q(w, "SELECT count(*) n FROM attachments WHERE state!='discarded'").n, 16);
		const first = jobs[0] as any;
		w.store.attachments.discard(stagingScope(), first.attachmentId, first.revision, w.service.gate);
		assert.equal(stage(w, 18, 10).state, "snapshotting");
	}),
	scenario("Q05 the staging byte quota counts 64 MiB of originals per principal", async w => {
		for (let n = 1; n <= 6; n++) stage(w, n, 10 * 1024 * 1024);
		stage(w, 7, 4 * 1024 * 1024);
		assert.throws(() => stage(w, 8, 1), (error: any) => error.status === 429);
		assert.equal(stage(w, 9, 1, "web:other").state, "snapshotting");
	}),
	scenario("Q06 a new conversation or agent clone inherits no grant", async w => {
		const a = await agentGrant(w);
		agentConversation(w, "clone-conv", "a2");
		assert.throws(() => w.store.attachments.activeGrant(a.attachmentId, "clone-conv", { kind: "agent", id: "a2" }, w.service.gate), refused("attachment_revoked"));
		assert.equal(w.store.attachments.activeGrant(a.attachmentId, a.id, { kind: "agent", id: a.agentId }, w.service.gate).sourceGrantId, a.grantId);
	}),
	scenario("Q07 an exact retry after restart returns the receipt and never rereads the source", async w => {
		const b = await bound(w, "a.txt", "BODY", uuid(70));
		rmSync(join(w.selector.host, "a.txt"));
		const who = w.principal(), next = restart(w);
		await next.service.recover();
		const again = await next.service.send({ convId: "main", principal: who, text: "send", images: [], references: [], src: { channel: "web" }, trust: "owner", submissionId: uuid(70), attachments: [b.attachmentId] });
		assert.equal(again.fresh, false);
		assert.equal(again.messageSeq, b.sent.messageSeq);
		await assert.rejects(() => next.service.send({ convId: "main", principal: who, text: "changed", images: [], references: [], src: { channel: "web" }, trust: "owner", submissionId: uuid(70), attachments: [b.attachmentId] }), refused("submission_conflict"));
	}),
	scenario("Q10 a revoke that wins the release barrier publishes nothing and leaves no reader", async w => {
		const b = await bound(w), session = w.bind();
		w.barrier.before = () => { revoke(w, b); };
		const { response } = await w.read(session, { attachmentId: b.attachmentId, view: "text" });
		assert.equal(response.status, 410);
		assert.equal(q(w, "SELECT count(*) n FROM attachment_read_leases").n, 0);
	}),
	scenario("Q10 a read linearized before the revoke delivers and the next read gets 410", async w => {
		const b = await bound(w), session = w.bind();
		assert.equal((await w.read(session, { attachmentId: b.attachmentId, view: "text" })).response.status, 200);
		revoke(w, b);
		assert.equal((await w.read(session, { attachmentId: b.attachmentId, view: "text" })).response.status, 410);
	}),
	scenario("Q10 a revoke after consumption reports consumed and cancels no newer activation", async w => {
		const b = await bound(w);
		w.store.consumeMainInput(uncertainInput(w, b.sent.messageSeq));
		const before = count(w, "main.user.dispatched");
		assert.equal(revoke(w, b).pendingDelivery, "consumed");
		assert.equal(count(w, "main.user.dispatched"), before);
	}),
	scenario("Q10 a revoke before any attempt cancels only its own pending delivery", async w => {
		const b = await bound(w), other = await bound(w, "b.txt");
		assert.equal(revoke(w, b).pendingDelivery, "cancelled");
		assert.deepEqual(w.store.pendingMainUsers("main").map((e: any) => e.seq), [other.sent.messageSeq]);
	}),
	scenario("Q10 the revoke receipt states what a revoke cannot take back", async w => {
		const limits: string[] = revoke(w, await bound(w)).limits;
		for (const limit of ["model_context_already_supplied", "downloaded_copies", "user_derived_outputs", "committed_collaboration_copies"]) assert(limits.includes(limit), limit);
	}),
	scenario("Q10 a revoked device is blocked everywhere while its committed grant stays readable", async w => {
		const record = device(w), who = w.api.devicePrincipal(record), service = w.service;
		writeFileSync(join(w.selector.host, "a.txt"), "BODY");
		writeFileSync(join(w.selector.host, "b.txt"), "BODY2");
		const opened = await service.openPicker(who, { convId: "main", draftId: DRAFT });
		const entries: any[] = (await service.listPicker(who, opened.pickerId, { directoryToken: opened.currentDirectoryToken }) as any).entries;
		const token = (name: string) => entries.find(row => row.name === name).entryToken;
		const a = service.select(who, opened.pickerId, { entryToken: token("a.txt"), operationId: uuid(1) });
		await service.whenSettled(a.attachmentId);
		const sent = await w.send({ attachments: [a.attachmentId] }, who);
		const b = service.select(who, opened.pickerId, { entryToken: token("b.txt"), operationId: uuid(2) });
		await service.whenSettled(b.attachmentId);
		storeDeviceStatus(w.store, "dev-1", "denied");
		const inactive = refused("attachment_owner_inactive");
		assert.throws(() => service.listPicker(who, opened.pickerId, {}), inactive);
		assert.throws(() => service.select(who, opened.pickerId, { entryToken: token("b.txt"), operationId: uuid(3) }), inactive);
		assert.throws(() => service.status(who, b.attachmentId), inactive);
		assert.throws(() => service.download(who, b.attachmentId), inactive);
		await assert.rejects(() => w.send({ attachments: [b.attachmentId] }, who), inactive);
		await assert.rejects(() => w.send({ attachments: [a.attachmentId], submissionId: sent.submissionId }, who), inactive);
		const request = new Request(`${ORIGIN}/api/attachments/${b.attachmentId}`);
		const denied = await w.api.handle(request, new URL(request.url), { trusted: false, device: w.store.getDevice("dev-1") });
		assert.equal(denied?.status, 401);
		const open = new Request(`${ORIGIN}/api/host-file-pickers`, { method: "POST", body: JSON.stringify({ convId: "main", draftId: DRAFT }) });
		assert.equal((await w.api.handle(open, new URL(open.url), { trusted: false, device: w.store.getDevice("dev-1") }))?.status, 401);
		assert.equal((await w.read(w.bind(), { attachmentId: a.attachmentId, view: "text" })).response.status, 200);
	}),
	scenario("Q10 agent deletion retires grants only after its exact session closed", async w => {
		const a = await agentGrant(w), order: string[] = [], hub = hubFor(w, order);
		hub.rt(a.id).sessionId = "rpc";
		await hub.deleteAgentConversation(a.id, () => { order.push("trash"); assert.equal(grantRow(w, a.grantId).revoked_at, null); return "entry"; });
		assert(order.indexOf("close_session") >= 0 && order.indexOf("close_session") < order.indexOf("trash"));
		assert.notEqual(grantRow(w, a.grantId).revoked_at, null);
		assert.equal(q(w, "SELECT hidden FROM conversations WHERE id=?", a.id).hidden, 1);
	}),
	scenario("Q10 an agent that is not quiescent keeps its grants and its epoch", async w => {
		const a = await agentGrant(w), hub = hubFor(w, []);
		hub.rt(a.id).rotating = true;
		await assert.rejects(() => hub.deleteAgentConversation(a.id, () => "entry"), /agent_busy/);
		assert.equal(grantRow(w, a.grantId).revoked_at, null);
		assert.equal(w.service.lifecycleEpoch(a.id), 1);
	}),
	scenario("Q10 a restored agent has a new epoch and cannot use old picker handles or grants", async w => {
		const a = await agentGrant(w), hub = hubFor(w, []), who = w.principal();
		const stale = await begin(w, "b.txt", "B", a.id, "22222222-2222-4222-8222-222222222222");
		await w.service.whenSettled(((await stale.selected.json()) as any).attachmentId);
		const picker = await begin(w, "c.txt", "C", a.id, "33333333-3333-4333-8333-333333333333");
		await w.service.whenSettled(((await picker.selected.clone().json()) as any).attachmentId);
		const held = w.selector.port.scopeOf(who, picker.picker.pickerId);
		await hub.deleteAgentConversation(a.id, () => "entry");
		w.store.setConversationHidden(a.id, false);
		assert.equal(w.service.lifecycleEpoch(a.id), 2);
		assert.equal(w.service.currentPicker(held), false);
		assert.throws(() => w.service.select(who, picker.picker.pickerId, { entryToken: picker.entry.entryToken, operationId: uuid(4) }), refused("attachment_scope_mismatch"));
		assert.throws(() => w.store.attachments.activeGrant(a.attachmentId, a.id, { kind: "agent", id: a.agentId }, w.service.gate), refused("attachment_revoked"));
		const unbound = ((await picker.selected.json()) as any).attachmentId;
		assert.equal(q(w, "SELECT state FROM attachments WHERE id=?", unbound).state, "discarded");
		assert.equal(w.service.status(who, (await w.select("d.txt", "D", "44444444-4444-4444-8444-444444444444", a.id)).attachmentId).state, "ready");
	}),
	scenario("Q11 a crash before sealing becomes an error even with a leftover directory", async w => {
		const job = stage(w, 1, 5) as any;
		mkdirSync(dir(w, job.attachmentId), { recursive: true });
		writeFileSync(join(dir(w, job.attachmentId), "original"), "hello");
		const next = restart(w);
		await next.service.recover();
		await next.service.whenSettled(job.attachmentId);
		const row = next.store["db"].query("SELECT state,error_code FROM attachments WHERE id=?").get(job.attachmentId);
		assert.deepEqual(row, { state: "error", error_code: "snapshot_incomplete" });
	}),
	scenario("Q11 a crash after sealing resumes preparation from the sealed bytes only", async w => {
		const job = stage(w, 1, 5) as any;
		mkdirSync(dir(w, job.attachmentId), { recursive: true });
		writeFileSync(join(dir(w, job.attachmentId), "original"), "hello", { mode: 0o600 });
		w.store.attachments.seal(job.attachmentId, { expectedRevision: job.revision, jobGeneration: job.jobGeneration }, { bytes: 5, sha256: sha("hello") }, w.service.gate);
		const next = restart(w);
		await next.service.recover();
		await next.service.whenSettled(job.attachmentId);
		const row = next.store["db"].query("SELECT state,sha256,job_generation FROM attachments WHERE id=?").get(job.attachmentId);
		assert.equal(row.state, "ready");
		assert.equal(row.sha256, sha("hello"));
		assert.notEqual(row.job_generation, job.jobGeneration);
	}),
	scenario("Q11 a worker from before the crash loses to the fresh job epoch", async w => {
		const job = stage(w, 1, 5) as any, gate = w.service.gate, a = w.store.attachments;
		mkdirSync(dir(w, job.attachmentId), { recursive: true });
		writeFileSync(join(dir(w, job.attachmentId), "original"), "hello", { mode: 0o600 });
		const sealed = a.seal(job.attachmentId, { expectedRevision: job.revision, jobGeneration: job.jobGeneration }, { bytes: 5, sha256: sha("hello") }, gate);
		const old = a.prepare(stagingScope(), job.attachmentId, { expectedRevision: sealed.revision, operationId: uuid(5), jobGeneration: crypto.randomUUID() }, gate);
		const next = restart(w);
		await next.service.recover();
		await next.service.whenSettled(job.attachmentId);
		assert.throws(() => next.store.attachments.publish(job.attachmentId, { expectedRevision: old.revision, jobGeneration: old.jobGeneration },
			{ originalSha256: sha("hello"), preparationRevision: old.preparationRevision, representationSha256: sha("x"), inspectedTextSha256: sha("x"), readMode: "text" }), refused("attachment_cas_conflict"));
	}),
	scenario("Q11 a corrupt ready blob fails closed at startup", async w => {
		const { attachmentId } = await w.select("a.txt", "BODY");
		writeFileSync(join(dir(w, attachmentId), "original"), "EVIL");
		const next = restart(w);
		await next.service.recover();
		assert.deepEqual(next.store["db"].query("SELECT state,error_code FROM attachments WHERE id=?").get(attachmentId), { state: "error", error_code: "attachment_original_unavailable" });
	}),
	scenario("Q11 a corrupt bound blob is marked unavailable and its grant stays revocable", async w => {
		const b = await bound(w), who = w.principal();
		writeFileSync(join(dir(w, b.attachmentId), "original"), "EVIL");
		const next = restart(w);
		await next.service.recover();
		assert.deepEqual(next.store["db"].query("SELECT state,error_code FROM attachments WHERE id=?").get(b.attachmentId), { state: "bound", error_code: "attachment_original_unavailable" });
		assert.equal(next.service.status(who, b.attachmentId).error, "attachment_original_unavailable");
		assert.equal(next.service.revoke(who, b.attachmentId, { grantId: b.grantId, expectedRevision: 1 }).revision, 2);
	}),
	scenario("Q11 an unknown dispatch is not replayed by startup and blocks cleanup", async w => {
		const b = await bound(w), who = w.principal();
		uncertainInput(w, b.sent.messageSeq);
		assert.equal(revoke(w, b).pendingDelivery, "uncertain");
		const before = count(w, "main.user.dispatched"), next = restart(w);
		await next.service.recover();
		assert.equal(next.store["db"].query("SELECT count(*) n FROM events WHERE type='main.user.dispatched'").get().n, before);
		await assert.rejects(() => next.service.cleanup(who, b.attachmentId, { reason: "owner_cleanup" }), refused("attachment_busy"));
	}),
	scenario("Q11 read leases of the previous process do not block cleanup forever", async w => {
		const b = await bound(w), who = w.principal(), a = w.store.attachments;
		a.acquireRead(a.activeGrant(b.attachmentId, "main", { kind: "main", id: "main" }, w.service.gate), w.service.gate);
		revoke(w, b);
		const calls: string[] = [];
		const next = restart(w, async (path: string) => { calls.push(path); renameSync(path, join(w.root, "after-restart")); return { ok: true, method: "trash" }; });
		await next.service.recover();
		assert.equal((await next.service.cleanup(who, b.attachmentId, { reason: "owner_cleanup" })).tombstone.trashed, true);
		assert.equal(calls.length, 1);
	}),
	scenario("Q16 explicit cleanup moves original and derived files to Trash and keeps a tombstone", async w => {
		const trash = fakeTrash(w), b = await bound(w, "a.txt", "BODY", uuid(80));
		revoke(w, b);
		const response = await cleanup(w, b.attachmentId), receipt: any = await response.json();
		assert.equal(response.status, 200);
		assert.deepEqual(trash.calls, [dir(w, b.attachmentId)]);
		assert.equal(existsSync(dir(w, b.attachmentId)), false);
		assert(existsSync(join(w.root, "fake-trash-1", "original")) && existsSync(join(w.root, "fake-trash-1", "derived")));
		assert.equal(receipt.tombstone.digest, sha("BODY"));
		assert.deepEqual(receipt.tombstone.submissionKeys, [uuid(80)]);
		assert.equal(receipt.tombstone.reason, "owner_cleanup");
		assert.equal(receipt.tombstone.trashed, true);
		assert(receipt.limits.includes("downloaded_copies"));
		assert.equal((await w.web(`/api/attachments/${b.attachmentId}/download`, { method: "GET" })).status, 410);
	}),
	scenario("Q16 a live grant answers busy 409 and touches nothing", async w => {
		const trash = fakeTrash(w), b = await bound(w), response = await cleanup(w, b.attachmentId);
		assert.equal(response.status, 409);
		assert.equal(((await response.json()) as any).error, "attachment_busy");
		assert.deepEqual(trash.calls, []);
		assert(existsSync(join(dir(w, b.attachmentId), "original")));
	}),
	scenario("Q16 an active reader answers busy until it has gone", async w => {
		const trash = fakeTrash(w), b = await bound(w), session = w.bind();
		let during = 0;
		w.barrier.before = async () => { revoke(w, b); during = (await cleanup(w, b.attachmentId)).status; };
		assert.equal((await w.read(session, { attachmentId: b.attachmentId, view: "text" })).response.status, 410);
		assert.equal(during, 409);
		assert.deepEqual(trash.calls, []);
		assert.equal((await cleanup(w, b.attachmentId)).status, 200);
	}),
	scenario("Q16 uncertain delivery answers busy until the input is settled", async w => {
		fakeTrash(w);
		const b = await bound(w), input = uncertainInput(w, b.sent.messageSeq);
		revoke(w, b);
		assert.equal((await cleanup(w, b.attachmentId)).status, 409);
		w.store.ackMainInput(input);
		assert.equal((await cleanup(w, b.attachmentId)).status, 200);
	}),
	scenario("Q16 a handled input no longer counts as uncertain delivery", async w => {
		fakeTrash(w);
		const b = await bound(w), input = uncertainInput(w, b.sent.messageSeq);
		revoke(w, b);
		w.store.appendEvent("main", "main.input.handled", { input_seq: input.seq, reason: "prompt_rejected" });
		assert.equal((await cleanup(w, b.attachmentId)).status, 200);
	}),
	scenario("Q16 a running worker answers busy and the discarded record cleans up after it stops", async w => {
		const trash = fakeTrash(w), hold = holdSeal(w);
		const { selected } = await begin(w, "a.txt");
		const { attachmentId } = await selected.json() as any;
		await hold.entered;
		w.service.discard(w.principal(), attachmentId, { expectedRevision: 1 });
		assert.equal((await cleanup(w, attachmentId)).status, 409);
		assert.deepEqual(trash.calls, []);
		hold.release();
		await w.service.whenSettled(attachmentId);
		assert.equal((await cleanup(w, attachmentId)).status, 200);
	}),
	scenario("Q16 a refused Trash move keeps every byte and the tombstone retries", async w => {
		const trash = fakeTrash(w), b = await bound(w);
		revoke(w, b);
		trash.fail = true;
		const failed = await cleanup(w, b.attachmentId);
		assert.equal(failed.status, 503);
		assert.equal(((await failed.json()) as any).error, "attachment_trash_failed");
		assert.equal(readFileSync(join(dir(w, b.attachmentId), "original"), "utf8"), "BODY");
		const created = q(w, "SELECT created_at FROM attachment_tombstones WHERE id=?", b.attachmentId).created_at;
		trash.fail = false;
		assert.equal((await cleanup(w, b.attachmentId)).status, 200);
		assert.equal(q(w, "SELECT created_at FROM attachment_tombstones WHERE id=?", b.attachmentId).created_at, created);
		assert.equal(trash.calls.length, 2);
	}),
	scenario("Q16 a cleaned error record leaves the staging quota only once it is in the Trash", async w => {
		const trash = fakeTrash(w), a = w.store.attachments, who = "web:quota";
		const jobs: any[] = Array.from({ length: 16 }, (_, n) => stage(w, n + 1, 10));
		for (const job of jobs) a.failJob(job.attachmentId, { expectedRevision: job.revision, jobGeneration: job.jobGeneration }, "fixture_failed");
		const first = jobs[0].attachmentId as string;
		mkdirSync(dir(w, first), { recursive: true });
		writeFileSync(join(dir(w, first), "original"), "hello");
		trash.fail = true;
		await assert.rejects(() => w.service.cleanup(who, first, {}), refused("attachment_trash_failed"));
		assert.throws(() => stage(w, 17, 10), (error: any) => error.status === 429);
		trash.fail = false;
		assert.equal((await w.service.cleanup(who, first, {})).tombstone.trashed, true);
		assert.equal(stage(w, 18, 10).state, "snapshotting");
		assert.throws(() => stage(w, 19, 10), (error: any) => error.status === 429);
		assert.equal(q(w, "SELECT count(*) n FROM attachments WHERE state='error'").n, 16);
		assert.equal(q(w, "SELECT count(*) n FROM attachment_tombstones WHERE id=?", first).n, 1);
		assert.equal(existsSync(join(w.root, "fake-trash-2", "original")), true);
	}),
	scenario("Q16 an old tombstone retry repeats the receipt and cannot resurrect anything", async w => {
		const trash = fakeTrash(w), b = await bound(w, "a.txt", "BODY", uuid(81));
		revoke(w, b);
		const first: any = await (await cleanup(w, b.attachmentId)).json();
		const second = await cleanup(w, b.attachmentId);
		assert.equal(second.status, 200);
		assert.deepEqual(await second.json(), first);
		assert.equal(trash.calls.length, 1);
		const retry = await w.send({ attachments: [b.attachmentId], submissionId: uuid(81) });
		assert.equal(retry.fresh, false);
		assert.equal(existsSync(dir(w, b.attachmentId)), false);
		assert.throws(() => w.store.attachments.discard(w.store.attachments.ownedScope(b.attachmentId, w.principal()), b.attachmentId, q(w, "SELECT revision r FROM attachments WHERE id=?", b.attachmentId).r, w.service.gate), refused("attachment_tombstoned"));
		await assert.rejects(() => w.send({ attachments: [b.attachmentId] }), refused("attachment_revoked"));
	}),
	scenario("Q16 without an injected trash the product Trash command receives exactly the owned attachment folder", async w => {
		// Bug 450: the product's own trash seam (ZGW_TRASH_BIN) points at a folder in this world, never at the operator's Trash.
		const bin = join(w.root, "Trash"), program = join(w.root, "fake-trash.sh");
		mkdirSync(bin);
		writeFileSync(program, `#!/bin/sh\nexec mv "$1" ${JSON.stringify(bin)}/\n`, { mode: 0o755 });
		const saved = process.env.ZGW_TRASH_BIN;
		process.env.ZGW_TRASH_BIN = program;
		try {
			const b = await bound(w);
			revoke(w, b);
			const receipt: any = await (await cleanup(w, b.attachmentId)).json();
			assert.equal(receipt.tombstone.trashed, true);
			assert.equal(existsSync(dir(w, b.attachmentId)), false);
			assert(statSync(join(bin, b.attachmentId)).isDirectory());
		} finally {
			if (saved === undefined) delete process.env.ZGW_TRASH_BIN; else process.env.ZGW_TRASH_BIN = saved;
		}
	}),
	scenario("Q16 housekeeping lists busy counts, never acts on a scan and cleans only selected ids", async (w, m) => {
		const trash = fakeTrash(w), busy = await bound(w), free = await bound(w, "b.txt");
		revoke(w, free);
		const bound_ = m.registry({ gc: {} as never, orphan: {} as never, worktree: {} as never, docker: {} as never, reconcile: {} as never, attachments: w.service.housekeeping }).find((c: any) => c.name === "attachment-cleanup");
		assert(bound_);
		assert.equal(bound_.confirmation, "operator");
		const engine = m.createHousekeeping({ collectors: [bound_], audit: { append() {} }, now: () => 0 });
		const [scan]: any[] = await engine.scan("web_open");
		assert.deepEqual(trash.calls, []);
		assert.deepEqual(scan.items.map((i: any) => i.candidate.details.attachmentId), [free.attachmentId]);
		revoke(w, busy);
		const uncertain = uncertainInput(w, busy.sent.messageSeq);
		const [again]: any[] = await engine.scan("web_open");
		const item = again.items.find((i: any) => i.candidate.details.attachmentId === busy.attachmentId);
		assert.equal(item.verdict.kind, "keep");
		assert.equal(item.candidate.details.busy.uncertain, 1);
		const target = again.items.find((i: any) => i.candidate.details.attachmentId === free.attachmentId).candidate.id;
		const result = await engine.clean({ ids: [target] }, "operator");
		assert.equal(result.cleaned.length, 1);
		assert.deepEqual(trash.calls, [dir(w, free.attachmentId)]);
		assert.equal(uncertain.seq > 0, true);
	}),
	scenario("Q16 the gateway registers the attachment category lazily because the service is declared later", async () => {
		const main = readFileSync(join(import.meta.dir, "../../src/main.ts"), "utf8");
		const start = main.indexOf("housekeepingRegistry({"), call = main.slice(start, main.indexOf("\n});", start));
		assert.match(call, /attachments: \{ list: \(\) => attachmentService\.housekeeping\.list\(\), cleanup: (\w+) => attachmentService\.housekeeping\.cleanup\(\1\) \}/);
		assert(start < main.indexOf("const attachmentService = new AttachmentService("));
	}),
	scenario("Q16 an operator cleans up a retired agent attachment the owner no longer reaches", async (w, m) => {
		const trash = fakeTrash(w), a = await agentGrant(w), hub = hubFor(w, []);
		await hub.deleteAgentConversation(a.id, () => "entry");
		const c = m.attachmentCleanup, deps = w.service.housekeeping;
		const [found] = await c.find(deps);
		assert.equal((await c.judge(found, deps)).kind, "act");
		assert.equal((await c.act(found, deps)).ok, true);
		assert.deepEqual(trash.calls, [dir(w, a.attachmentId)]);
	}),
];
