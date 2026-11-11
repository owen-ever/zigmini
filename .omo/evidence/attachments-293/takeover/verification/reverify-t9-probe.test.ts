import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DRAFT, ORIGIN, sha, world } from "../../../../../test/fixtures/attachments/api/world.ts";
import { lifecycleModules } from "../../../../../test/unit/attachment-lifecycle.guards.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const root = resolve(import.meta.dir, "../../../../..");
const m: any = await lifecycleModules(join(root, "src"));
const uuid = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const q = (w: any, sql: string, ...a: unknown[]) => w.store.db.query(sql).get(...a);
const dir = (w: any, id: string) => join(w.root, "attachments", id);
const scopeFor = (owner: string) => ({ ownerPrincipal: owner, draftId: DRAFT, convId: "main", convEpoch: 1, recipient: { kind: "main", id: "main", epoch: 1 } });
const stage = (w: any, n: number, bytes: number, owner = "web:p") => w.store.attachments.select({ scope: scopeFor(owner), operationId: uuid(n), entryIdentity: { n }, sourceIdentity: { n, root: "home", segments: ["gone"] },
	name: `${n}.txt`, format: "txt", bytes, jobGeneration: crypto.randomUUID() }, w.service.gate);
async function bound(w: any, name = "a.txt", body = "BODY", submissionId?: string) {
	const { attachmentId } = await w.select(name, body);
	const sent = await w.send({ attachments: [attachmentId], ...(submissionId ? { submissionId } : {}) });
	return { attachmentId, sent, grantId: sent.attachments[0].grantId as string };
}
const revoke = (w: any, b: any) => w.service.revoke(w.principal(), b.attachmentId, { grantId: b.grantId, expectedRevision: 1 });
const cleanup = (w: any, id: string) => w.web(`/api/attachments/${id}/cleanup`, { body: { reason: "owner_cleanup" } });
function restart(w: any, selector: unknown = null) {
	w.store.close?.();
	const store = new w.modules.Store(join(w.root, "data"));
	const service = new w.modules.AttachmentService({ store, runtimeHome: w.root, selector, helper: null, bindings: new w.modules.ManagedBindings(store), emit: () => {}, agentExists: () => true });
	return { store, service };
}
const run = (name: string, body: (w: any) => Promise<void>) => test(name, async () => {
	const w: any = world(m);
	try { await body(w); } finally { w.close(); }
});
const code = (fn: () => unknown) => { try { fn(); return "none"; } catch (e: any) { return e.code ?? e.message; } };
const acode = async (fn: () => Promise<unknown>) => { try { await fn(); return "none"; } catch (e: any) { return e.code ?? e.message; } };

run("P1 revoke inside release barrier wins; later read is 410", async w => {
	const b = await bound(w), s = w.bind();
	let entered = 0;
	w.barrier.before = () => { entered += 1; revoke(w, b); };
	expect((await w.read(s, { attachmentId: b.attachmentId, view: "text" })).response.status).toBe(410);
	expect(entered).toBe(1);
	expect(q(w, "SELECT count(*) n FROM attachment_read_leases").n).toBe(0);
	w.barrier.before = undefined;
	expect((await w.read(s, { attachmentId: b.attachmentId, view: "text" })).response.status).toBe(410);
});
run("P1b read released first returns 200, then revoke, then 410", async w => {
	const b = await bound(w), s = w.bind();
	expect((await w.read(s, { attachmentId: b.attachmentId, view: "text" })).response.status).toBe(200);
	revoke(w, b);
	expect((await w.read(s, { attachmentId: b.attachmentId, view: "text" })).response.status).toBe(410);
});
run("P2 active read and uncertain delivery are 409, then real Trash with tombstone", async w => {
	const b = await bound(w, "a.txt", "BODY", uuid(1)), s = w.bind();
	const statuses: number[] = [];
	w.barrier.before = async () => { revoke(w, b); statuses.push((await cleanup(w, b.attachmentId)).status); };
	await w.read(s, { attachmentId: b.attachmentId, view: "text" });
	w.barrier.before = undefined;
	const input = w.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: b.sent.messageSeq } });
	statuses.push((await cleanup(w, b.attachmentId)).status);
	expect(statuses).toEqual([409, 409]);
	expect(readFileSync(join(dir(w, b.attachmentId), "original"), "utf8")).toBe("BODY");
	w.store.ackMainInput(input);
	const response = await cleanup(w, b.attachmentId), receipt: any = await response.json();
	expect(response.status).toBe(200);
	expect(existsSync(dir(w, b.attachmentId))).toBe(false);
	expect(readFileSync(join(homedir(), ".Trash", b.attachmentId, "original"), "utf8")).toBe("BODY");
	expect(receipt.tombstone.digest).toBe(sha("BODY"));
	expect(receipt.tombstone.trashed).toBe(true);
	expect(receipt.tombstone.submissionKeys).toEqual([uuid(1)]);
});
run("P3 retry of an old tombstone cannot resurrect", async w => {
	(w.service as any).o.trash = async () => ({ ok: true, method: "trash" });
	const b = await bound(w, "a.txt", "BODY", uuid(2)), who = w.principal();
	revoke(w, b);
	expect((await cleanup(w, b.attachmentId)).status).toBe(200);
	const grants = q(w, "SELECT count(*) n FROM attachment_grants").n, pending = w.store.pendingMainUsers("main").length;
	const retry = await w.send({ attachments: [b.attachmentId], submissionId: uuid(2) });
	expect(retry.fresh).toBe(false);
	expect(q(w, "SELECT count(*) n FROM attachment_grants").n).toBe(grants);
	expect(w.store.pendingMainUsers("main").length).toBe(pending);
	expect(await acode(() => w.send({ attachments: [b.attachmentId] }))).toBe("attachment_revoked");
	expect(code(() => w.service.prepare(who, b.attachmentId, { operationId: uuid(3), expectedRevision: 1 }))).not.toBe("none");
	expect((await w.read(w.bind(), { attachmentId: b.attachmentId, view: "text" })).response.status).toBe(410);
	const next = restart(w);
	next.service.recover();
	expect(next.store.attachments.tombstoneOf(b.attachmentId).trashed).toBe(true);
	expect(next.store.db.query("SELECT state FROM attachments WHERE id=?").get(b.attachmentId).state).toBe("revoked");
});
run("P4 corrupt sealed blob fails closed on restart and publishes nothing", async w => {
	const job = stage(w, 1, 5);
	mkdirSync(dir(w, job.attachmentId), { recursive: true });
	writeFileSync(join(dir(w, job.attachmentId), "original"), "hello", { mode: 0o600 });
	w.store.attachments.seal(job.attachmentId, { expectedRevision: job.revision, jobGeneration: job.jobGeneration }, { bytes: 5, sha256: sha("hello") }, w.service.gate);
	writeFileSync(join(dir(w, job.attachmentId), "original"), "EVIL!");
	const next = restart(w);
	next.service.recover();
	await next.service.whenSettled(job.attachmentId);
	const row = next.store.db.query("SELECT state,error_code,prepared_manifest_json p FROM attachments WHERE id=?").get(job.attachmentId);
	expect(row).toEqual({ state: "error", error_code: "attachment_original_unavailable", p: null });
});
run("P4b a bound blob corrupted while running refuses the read with 410", async w => {
	const b = await bound(w), s = w.bind();
	writeFileSync(join(dir(w, b.attachmentId), "original"), "EVIL");
	expect((await w.read(s, { attachmentId: b.attachmentId, view: "text" })).response.status).toBe(410);
});
run("P5 startup never touches the selector and fabricates no grant", async w => {
	const job = stage(w, 1, 5);
	const orphan = uuid(99);
	for (const id of [job.attachmentId, orphan]) { mkdirSync(dir(w, id), { recursive: true }); writeFileSync(join(dir(w, id), "original"), "hello", { mode: 0o600 }); }
	const touched: string[] = [];
	const spy = new Proxy({}, { get: (_t, key) => { touched.push(String(key)); throw new Error("selector_touched"); } });
	const next = restart(w, spy);
	next.service.recover();
	await next.service.whenSettled(job.attachmentId);
	expect(touched).toEqual([]);
	expect(next.store.db.query("SELECT state,error_code FROM attachments WHERE id=?").get(job.attachmentId)).toEqual({ state: "error", error_code: "snapshot_incomplete" });
	expect(next.store.db.query("SELECT count(*) n FROM attachment_grants").get().n).toBe(0);
	expect(next.store.db.query("SELECT count(*) n FROM attachments WHERE id=?").get(orphan).n).toBe(0);
});
run("P6 revoked device is blocked on every surface while the committed grant remains", async w => {
	w.store.createDevice({ id: "dev-1", name: "phone", secretHash: "hash", code: "123456" });
	w.store.setDeviceStatus("dev-1", "approved");
	const who = w.api.devicePrincipal(w.store.getDevice("dev-1")), service = w.service;
	writeFileSync(join(w.selector.host, "a.txt"), "BODY");
	writeFileSync(join(w.selector.host, "b.txt"), "BODY2");
	const opened = await service.openPicker(who, { convId: "main", draftId: DRAFT });
	const entries: any[] = (await service.listPicker(who, opened.pickerId, { directoryToken: opened.currentDirectoryToken })).entries;
	const token = (name: string) => entries.find(row => row.name === name).entryToken;
	const a = service.select(who, opened.pickerId, { entryToken: token("a.txt"), operationId: uuid(1) });
	await service.whenSettled(a.attachmentId);
	await w.send({ attachments: [a.attachmentId] }, who);
	const b = service.select(who, opened.pickerId, { entryToken: token("b.txt"), operationId: uuid(2) });
	await service.whenSettled(b.attachmentId);
	w.store.setDeviceStatus("dev-1", "denied");
	const seen = { list: code(() => service.listPicker(who, opened.pickerId, {})), select: code(() => service.select(who, opened.pickerId, { entryToken: token("b.txt"), operationId: uuid(3) })),
		status: code(() => service.status(who, b.attachmentId)), download: code(() => service.download(who, b.attachmentId)),
		send: await acode(() => w.send({ attachments: [b.attachmentId] }, who)) };
	expect(seen).toEqual({ list: "attachment_owner_inactive", select: "attachment_owner_inactive", status: "attachment_owner_inactive", download: "attachment_owner_inactive", send: "attachment_owner_inactive" });
	const request = new Request(`${ORIGIN}/api/attachments/${b.attachmentId}/download`);
	expect((await w.api.handle(request, new URL(request.url), { trusted: false, device: w.store.getDevice("dev-1") }))?.status).toBe(401);
	expect((await w.read(w.bind(), { attachmentId: a.attachmentId, view: "text" })).response.status).toBe(200);
});
function hubFor(w: any) {
	const omo = { command: async (type: string) => type === "open_session" ? { sessionId: "rpc", state: { sessionId: "durable" } } : {}, send() {} };
	const hub = new w.modules.Hub(w.store, new w.modules.DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents: w.service }, () => {});
	hub.attachOmo(omo);
	hub.onOmoStatus("ready");
	return hub;
}
run("P7 agent deletion, clone and restore epochs", async w => {
	(w.service as any).o.trash = async () => ({ ok: true, method: "trash" });
	w.store.createConversation("ac", "agent", "a1");
	const { attachmentId } = await w.select("a.txt", "BODY", DRAFT, "ac");
	const sent = await w.send({ convId: "ac", attachments: [attachmentId] });
	w.store.appendEvent("ac", "main.user.dispatched", { message_seq: sent.messageSeq });
	w.store.createConversation("clone", "agent", "a2");
	const active = (conv: string, id: string) => code(() => w.store.attachments.activeGrant(attachmentId, conv, { kind: "agent", id }, w.service.gate));
	expect(active("clone", "a2")).toBe("attachment_revoked");
	expect(active("ac", "a1")).toBe("none");
	const hub = hubFor(w);
	await hub.deleteAgentConversation("ac", () => "entry");
	expect(w.service.lifecycleEpoch("ac")).toBe(2);
	w.store.setConversationHidden("ac", false);
	expect(active("ac", "a1")).toBe("attachment_revoked");
	expect(q(w, "SELECT revoked_at IS NOT NULL r FROM attachment_grants WHERE attachment_id=?", attachmentId).r).toBe(1);
	const owner = await cleanup(w, attachmentId);
	console.log("OBSERVED P7 owner cleanup of a retired agent attachment", owner.status, await owner.clone().text());
	const items = await m.attachmentCleanup.find(w.service.housekeeping);
	expect(items.map((c: any) => c.details.attachmentId)).toContain(attachmentId);
});
run("P8 count quota 16 with 429 and no automatic deletion; discard updates it", async w => {
	const jobs = Array.from({ length: 16 }, (_, n) => stage(w, n + 1, 10));
	let error: any;
	try { stage(w, 17, 10); } catch (e) { error = e; }
	expect([error?.code, error?.status]).toEqual(["staging_quota_exceeded", 429]);
	expect(q(w, "SELECT count(*) n FROM attachments").n).toBe(16);
	expect(q(w, "SELECT count(*) n FROM attachments WHERE state='discarded'").n).toBe(0);
	w.store.attachments.discard(scopeFor("web:p"), jobs[0].attachmentId, jobs[0].revision, w.service.gate);
	expect(stage(w, 18, 10).state).toBe("snapshotting");
	expect(() => stage(w, 19, 10)).toThrow();
});
run("P8b byte quota boundary is exactly 64 MiB", async w => {
	const a = stage(w, 1, 64 * 1024 * 1024);
	expect(a.state).toBe("snapshotting");
	expect(() => stage(w, 2, 1)).toThrow();
	w.store.attachments.discard(scopeFor("web:p"), a.attachmentId, a.revision, w.service.gate);
	expect(stage(w, 3, 64 * 1024 * 1024).state).toBe("snapshotting");
});
run("P8c HTTP select over quota answers 429 staging_quota_exceeded", async w => {
	writeFileSync(join(w.selector.host, "x.txt"), "hello");
	const picker: any = await (await w.web("/api/host-file-pickers", { body: { convId: "main", draftId: DRAFT } })).json();
	const listed: any = await (await w.web(`/api/host-file-pickers/${picker.pickerId}/list`, { body: { directoryToken: picker.currentDirectoryToken } })).json();
	for (let n = 1; n <= 16; n++) stage(w, n, 10, w.principal());
	const response = await w.web(`/api/host-file-pickers/${picker.pickerId}/select`, { body: { entryToken: listed.entries[0].entryToken, operationId: uuid(50) } });
	expect(response.status).toBe(429);
	expect(((await response.json()) as any).error).toBe("staging_quota_exceeded");
});
run("P8d records explicitly cleaned from the error state stop counting against the quota", async w => {
	(w.service as any).o.trash = async () => ({ ok: true, method: "trash" });
	const owner = "web:p";
	for (let n = 1; n <= 16; n++) {
		const job = stage(w, n, 10, owner);
		w.store.attachments.failJob(job.attachmentId, { expectedRevision: job.revision, jobGeneration: job.jobGeneration }, "preparation_failed");
		const receipt = await w.service.cleanup(owner, job.attachmentId, { reason: "owner_cleanup" });
		expect(receipt.tombstone.trashed).toBe(true);
	}
	console.log("OBSERVED P8d quota count", q(w, "SELECT count(*) n FROM attachments WHERE owner_principal=? AND state NOT IN ('bound','revoked','discarded')", owner).n,
		"tombstones", q(w, "SELECT count(*) n FROM attachment_tombstones").n);
	expect(stage(w, 17, 10, owner).state).toBe("snapshotting");
});
test("P9 main.ts housekeeping registration", () => {
	const main = readFileSync(join(root, "src/main.ts"), "utf8");
	const call = /housekeepingRegistry\(\{[\s\S]*?\n\}\);/.exec(main)?.[0] ?? "";
	console.log("OBSERVED P9 attachments passed to housekeepingRegistry:", /\battachments\s*:/.test(call));
	const bound = m.registry({ gc: {}, orphan: {}, worktree: {}, docker: {}, reconcile: {} }).map((c: any) => c.name);
	console.log("OBSERVED P9 category without the dependency:", bound.includes("attachment-cleanup"));
});
void unlinkSync;
