import { spyOn } from "bun:test";
import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import * as fs from "node:fs";
import { closeSync, existsSync, fstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { withAgent } from "../fixtures/agent-control.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";

// Todo 24 (PV-24, PV-28): an agent knowledge lock belongs to one session incarnation and is recovered only on definite end evidence
// (the kernel lock of the holder's descriptor), and collaboration leftovers are listed with why they stay, moved to the product trash
// (.collaboration/trash) only when an operator selects them and they are still the scanned, unreferenced entry.
// The modules are parameters so test/mutation/agent-isolation-t24.test.ts can run these guards against a mutated copy.

export async function load(src: string, root: string = join(src, "..")) {
	const controlPath = join(root, "host/omo-bridge/agent-control.ts");
	return {
		controlPath,
		control: await import(controlPath) as typeof import("../../host/omo-bridge/agent-control.ts"),
		storage: await import(join(src, "store.ts")) as typeof import("../../src/store.ts"),
		core: await import(join(src, "agent/file-core.ts")) as typeof import("../../src/agent/file-core.ts"),
		artifacts: await import(join(src, "agent/artifacts.ts")) as typeof import("../../src/agent/artifacts.ts"),
		collector: await import(join(src, "housekeeping/collectors/agent-collaboration.ts")) as typeof import("../../src/housekeeping/collectors/agent-collaboration.ts"),
		engine: await import(join(src, "housekeeping/engine.ts")) as typeof import("../../src/housekeeping/engine.ts"),
		registry: await import(join(src, "housekeeping/registry.ts")) as typeof import("../../src/housekeeping/registry.ts"),
	};
}
type Modules = Awaited<ReturnType<typeof load>>;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/agent-control.ts", anchor: "return held.dev === named.dev && held.ino === named.ino && lockRecord(", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (this.fd !== undefined && this.current(this.fd)) return true;", lines: 4 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (prior && prior.incarnation === undefined && live(prior.pid))", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (this.fd !== undefined && this.current(this.fd)) unlinkSync(this.path);", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "const claimLock = (): boolean =>", lines: 1 },
	{ file: "src/agent/file-core.ts", anchor: "if (native().flock(fd, LOCK_EX | LOCK_NB) === 0) return true;", lines: 3 },
	{ file: "src/agent/file-core.ts", anchor: "if (!lockDescriptor(fd)) { closeSync(fd); return null; }", lines: 1 },
	{ file: "src/agent/file-core.ts", anchor: "if (named && identity(held, named)) return fd;", lines: 1 },
	{ file: "src/agent/file-core.ts", anchor: "if (taken !== -1) { closeSync(taken); throw", lines: 1 },
	{ file: "src/agent/file-core.ts", anchor: "if (!lockDescriptor(fd)) throw new AgentContentError(\"publish_failed\"", lines: 1 },
	{ file: "src/agent/file-core.ts", anchor: "if (input.expected !== undefined && contentIdentity(before) !== input.expected)", lines: 2 },
	{ file: "src/agent/file-core.ts", anchor: "try { return !lockDescriptor(fd); } finally", lines: 1 },
	{ file: "src/store.ts", anchor: "if (!request) return \"request_unknown\";", lines: 2 },
	{ file: "src/store.ts", anchor: "if (activations.some(a => a.state === \"unknown\")) return \"activation_unknown\";", lines: 2 },
	{ file: "src/store.ts", anchor: "if (stage?.state !== \"invalidated\") return \"stage_open\";", lines: 1 },
	{ file: "src/store.ts", anchor: "OR (a.request_id IS NULL AND NOT EXISTS (SELECT 1 FROM agent_artifact_stages s", lines: 2 },
	{ file: "src/store.ts", anchor: "if (this.agentArtifactKeep(artifact) !== null) throw", lines: 1 },
	{ file: "src/agent/artifacts.ts", anchor: "const keep = requestId === undefined ? \"receipt_unknown\"", lines: 8 },
	{ file: "src/agent/artifacts.ts", anchor: "const keep = this.store.agentRequestKeep(request.name);", lines: 2 },
	{ file: "src/agent/artifacts.ts", anchor: "if (entry.name.startsWith(\".pending-\")) {", lines: 2 },
	{ file: "src/agent/artifacts.ts", anchor: "if (artifact && artifact.state !== \"trashed\") {", lines: 1 },
	{ file: "src/agent/artifacts.ts", anchor: "const keep = artifact ? (bytes === artifact.bytes", lines: 3 },
	{ file: "src/agent/artifacts.ts", anchor: "if (!item && this.store.agentArtifact(key))", lines: 4 },
	{ file: "src/agent/artifacts.ts", anchor: "if (tombstone) this.checkBytes(", lines: 1 },
	{ file: "src/agent/artifacts.ts", anchor: "if (artifact.state !== \"trashed\") this.checkBytes(", lines: 1 },
	{ file: "src/housekeeping/collectors/agent-collaboration.ts", anchor: "row.kind === \"artifact\" ? `agent-collaboration:${row.key}`", lines: 1 },
	{ file: "src/housekeeping/collectors/agent-collaboration.ts", anchor: "if (row.keep !== null) return { kind: \"keep\", why: row.keep };", lines: 1 },
];

type Session = { entries: { name: string; data: unknown }[] };
const warned = (api: Session) => api.entries.some((entry) => entry.name === "zgw.agent_warning" && (entry.data as { code?: string }).code === "knowledge_locked");
const LOCKED = { block: true, reason: "agent_knowledge_locked" };
const lockRecord = (knowledge: string) => JSON.parse(readFileSync(join(knowledge, ".lock"), "utf8")) as { sessionId: string; pid: number; incarnation?: string };
async function deadPid(): Promise<number> {
	const child = Bun.spawn(["/usr/bin/true"]);
	await child.exited;
	return child.pid;
}

/** A separate process that holds the knowledge lock through KnowledgeLock (test/fixtures/agent-lock-holder.ts). */
async function holder(m: Modules, knowledge: string, sessionId: string) {
	const proc = Bun.spawn(["bun", join(import.meta.dir, "../fixtures/agent-lock-holder.ts"), m.controlPath, knowledge, sessionId], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
	const reader = proc.stdout.getReader();
	let text = "";
	const deadline = AbortSignal.timeout(30_000);
	while (!text.includes("\n")) {
		if (deadline.aborted) { proc.kill("SIGKILL"); throw new Error("lock_holder_no_answer"); }
		const chunk = await Promise.race([reader.read(), new Promise<never>((_, reject) => deadline.addEventListener("abort", () => reject(new Error("lock_holder_no_answer")), { once: true }))]);
		if (chunk.done) throw new Error(`lock_holder_exited:${text}`);
		text += new TextDecoder().decode(chunk.value);
	}
	reader.releaseLock();
	return { line: text.trim(), crash: async () => { proc.kill("SIGKILL"); await proc.exited; } };
}

function cleanupWorld(m: Modules) {
	const world = admissionWorld(m.storage);
	const root = realpathSync(world.root);
	const core = new m.core.AgentContentFiles(root);
	const artifacts = new m.artifacts.AgentArtifacts(core, world.store, world.gate);
	const deps = {
		list: () => artifacts.cleanupItems().map((item) => ({ kind: item.kind, key: item.key, identity: item.identity, bytes: item.bytes, keep: item.keep, target: join(root, ...item.parts) })),
		cleanup: async (key: string, identity: string) => artifacts.trashCleanup(key, identity),
	};
	const audit: AuditLine[] = [];
	const housekeeping = m.engine.createHousekeeping({ collectors: [m.registry.bind(m.collector.agentCollaborationCleanup, deps)], audit: { append: (line) => audit.push(line) }, now: Date.now });
	type Item = ReturnType<typeof world.enqueue>;
	const running = (key: string) => { const item = world.enqueue(key); world.store.consumeMainInput(world.admit(item), world.entry(item.binding)); return item; };
	const end = (item: Item) => {
		const activation = world.store.getAgentActivation(item.activation.id);
		if (!activation?.binding) throw new TypeError("fixture_activation_missing");
		world.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: activation.id, ownedInFlight: 0, reconciled: true }, activation.binding);
		world.store.finalizeAgentActivation(item.activation.id, () => world.gate);
		world.store.appendEvent("target", "turn.completed", {});
	};
	const sealed = (bytes: string) => core.publish({ directory: [".collaboration", "artifacts"], name: crypto.randomUUID(), bytes: Buffer.from(bytes), immutable: true, exact: true }).name;
	/** A snapshot receipt as the bridge writes it (agent-collaboration-files.ts): claim.json, then complete.json when it finished. */
	const receipt = (key: string, claim: Record<string, unknown>, complete?: Record<string, unknown>) => {
		core.publish({ directory: [".collaboration", "snapshots", key], name: "claim.json", bytes: Buffer.from(JSON.stringify(claim)), immutable: true, exact: true });
		if (complete) core.publish({ directory: [".collaboration", "snapshots", key], name: "complete.json", bytes: Buffer.from(JSON.stringify(complete)), immutable: true, exact: true });
	};
	const workspace = (requestId: string) => {
		const dir = join(root, ".collaboration", "work", "agent", "1", requestId, "outputs");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "draft.txt"), `draft of ${requestId}`);
		return [".collaboration", "work", "agent", "1", requestId];
	};
	/** A result the DB refused after its file was sealed (stale revision): a sealed file no row names. */
	const refusedResult = (item: Item, bytes: string) => {
		const request = world.store.getAgentRequest(item.request.id);
		if (!request) throw new TypeError("fixture_request_missing");
		throws(() => artifacts.prepareResult({ requestId: request.id, expectedRevision: request.revision + 7, files: [{ bytes: Buffer.from(bytes), name: "r.txt", mediaType: "text/plain" }] }, item.binding), { code: "result_conflict" });
		const names = readdirSync(join(root, ".collaboration", "artifacts")).filter((name) => !name.startsWith(".") && world.store.agentArtifactBySealedName(name) === null);
		return names.find((name) => readFileSync(join(root, ".collaboration", "artifacts", name), "utf8") === bytes) ?? "";
	};
	const item = (kind: string, key: string) => artifacts.cleanupItems().find((entry) => entry.kind === kind && entry.key === key);
	const candidates = async () => (await housekeeping.scan("web_open"))[0]?.items ?? [];
	const trashed = (...parts: string[]) => join(root, ".collaboration", "trash", ...parts);
	return { ...world, root, core, artifacts, housekeeping, audit, running, end, sealed, receipt, workspace, refusedResult, item, candidates, trashed,
		close() { core[Symbol.dispose](); world.close(); } };
}
type CleanupWorld = ReturnType<typeof cleanupWorld>;
async function withCleanup(m: Modules, body: (w: CleanupWorld) => Promise<void> | void): Promise<void> {
	const w = cleanupWorld(m);
	try { await body(w); } finally { w.close(); }
}
const seal = (name: string) => `.collaboration/artifacts/${name}`;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T24 H: a claim folder left by a crash is no proof of a live owner and the next session writes", run: (m) => withAgent(m.control, async (f) => {
		// Given: the owner ended and a crash left the old claim folder behind (fail-first L1: locked forever).
		await f.api.emit("session_shutdown");
		mkdirSync(join(f.knowledge, ".lock.claim"));
		// When: a new session starts.
		const next = await f.start("session-n");
		// Then: it takes the lock and writes.
		strictEqual(warned(next), false);
		strictEqual(await f.call(next, "write", { path: "notes/n.md", content: "N" }), undefined);
		strictEqual(lockRecord(f.knowledge).sessionId, "session-n");
	}) },
	{ name: "T24 A: a second incarnation of a session waits for the first, whose end never frees the live incarnation's lock", run: (m) => withAgent(m.control, async (f) => {
		// Given: incarnation 1 of session-a holds the lock; incarnation 2 of the same session starts (fail-first L2: both wrote).
		const first = lockRecord(f.knowledge);
		const second = await f.start("session-a");
		// Then: incarnation 2 is refused while incarnation 1 lives.
		ok(warned(second));
		deepStrictEqual(await f.call(second, "write", { path: "notes/i2.md", content: "2" }), LOCKED);
		// When: incarnation 1 ends, incarnation 2 takes the lock under its own receipt.
		await f.api.emit("session_shutdown");
		strictEqual(existsSync(join(f.knowledge, ".lock")), false);
		strictEqual(await f.call(second, "write", { path: "notes/i2.md", content: "2" }), undefined);
		const now = lockRecord(f.knowledge);
		strictEqual(now.sessionId, "session-a");
		notStrictEqual(now.incarnation, first.incarnation);
		// And: a later end event of incarnation 1 and another session leave incarnation 2's lock in place.
		await f.api.emit("session_shutdown");
		const other = await f.start("session-c");
		deepStrictEqual(await f.call(other, "write", { path: "notes/c.md", content: "C" }), LOCKED);
		strictEqual(lockRecord(f.knowledge).incarnation, now.incarnation);
		strictEqual(await f.call(second, "write", { path: "notes/i3.md", content: "3" }), undefined);
	}) },
	{ name: "T24 A: a live holder keeps its lock whatever PID or age its record shows, and its crash frees it even when its PID is reused", run: (m) => withAgent(m.control, async (f) => {
		// Given: another process holds the lock through KnowledgeLock.
		await f.api.emit("session_shutdown");
		const held = await holder(m, f.knowledge, "holder");
		try {
			strictEqual(held.line, "CLAIMED");
			// When: its record names a dead PID and is a year old (fail-first L4: a PID alone handed the lock over).
			const record = lockRecord(f.knowledge);
			writeFileSync(join(f.knowledge, ".lock"), JSON.stringify({ ...record, pid: await deadPid() }));
			const old = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
			utimesSync(join(f.knowledge, ".lock"), old, old);
			const next = await f.start("session-n");
			// Then: the live holder keeps it.
			ok(warned(next));
			deepStrictEqual(await f.call(next, "write", { path: "notes/n.md", content: "N" }), LOCKED);
			// When: the holder crashes and its PID now names a live process (fail-first L3: locked while that PID lived).
			await held.crash();
			writeFileSync(join(f.knowledge, ".lock"), JSON.stringify({ ...record, pid: process.pid }));
			// Then: the crash is the end evidence; the waiting session writes.
			strictEqual(await f.call(next, "write", { path: "notes/n.md", content: "N" }), undefined);
			strictEqual(lockRecord(f.knowledge).sessionId, "session-n");
		} finally { await held.crash(); }
	}) },
	{ name: "T24 A: a held lock stays held across writes, and a replaced or overwritten lock file lets no other session in", run: (m) => withAgent(m.control, async (f) => {
		// Given: session-a holds the lock; its record is dated in the past.
		const lock = join(f.knowledge, ".lock");
		const old = new Date(Date.now() - 60_000);
		utimesSync(lock, old, old);
		// When/Then: a write keeps the held lock as it is (never released and taken again).
		strictEqual(await f.call(f.api, "write", { path: "notes/a1.md", content: "1" }), undefined);
		strictEqual(Math.floor(statSync(lock).mtimeMs / 1000), Math.floor(old.getTime() / 1000));
		// When: the lock file is replaced by a copy of the same record (a new file at the same path).
		writeFileSync(join(f.knowledge, "lock-copy"), readFileSync(lock));
		renameSync(join(f.knowledge, "lock-copy"), lock);
		// Then: the owner takes the new file and another session is still refused.
		strictEqual(await f.call(f.api, "write", { path: "notes/a2.md", content: "2" }), undefined);
		const other = await f.start("session-b");
		deepStrictEqual(await f.call(other, "write", { path: "notes/b.md", content: "B" }), LOCKED);
		// When: the record is overwritten with another incarnation while session-a holds the kernel lock.
		const ours = lockRecord(f.knowledge).incarnation;
		writeFileSync(lock, JSON.stringify({ ...lockRecord(f.knowledge), incarnation: "forged" }));
		// Then: no other holder exists, so session-a takes its lock back and session-b stays refused.
		strictEqual(await f.call(f.api, "write", { path: "notes/a3.md", content: "3" }), undefined);
		strictEqual(lockRecord(f.knowledge).incarnation, ours);
		deepStrictEqual(await f.call(other, "write", { path: "notes/b.md", content: "B" }), LOCKED);
	}) },
	{ name: "T24 A: a lock taken on a file that was replaced meanwhile is taken again on the file the path names", run: (m) => withCleanup(m, async (w) => {
		// Given: a lock file that a releasing holder unlinks and another claimant creates again right after this claim locked it.
		const path = join(w.root, "probe.lock");
		writeFileSync(path, "");
		const original = fs.lstatSync;
		const spy = spyOn(fs, "lstatSync").mockImplementationOnce(((...args: Parameters<typeof fs.lstatSync>) => {
			unlinkSync(args[0]);
			writeFileSync(args[0], "");
			return original(...args);
		}) as never);
		let fd: number | null;
		try { fd = m.core.lockFile(path); } finally { spy.mockRestore(); }
		// Then: the descriptor returned is the one of the file the path names now.
		ok(fd !== null);
		try { strictEqual(fstatSync(fd).ino, statSync(path).ino); } finally { closeSync(fd); }
	}) },
	{ name: "T24 A: the move to the product trash refuses an entry that is no longer the scanned one", run: (m) => withCleanup(m, async (w) => {
		// Given: a sealed file and the identity a scan saw.
		const name = w.sealed("MOVE");
		const identity = w.core.list([".collaboration", "artifacts"]).find((entry) => entry.name === name)!.identity;
		const move = (expected: string) => w.core.move({ from: [".collaboration", "artifacts", name], to: [".collaboration", "trash", name], kind: "file", expected });
		// When/Then: another identity is refused and the file stays; the scanned identity moves it.
		throws(() => move("0:0:0"), { code: "file_changed" });
		ok(existsSync(join(w.root, ".collaboration", "artifacts", name)));
		move(identity);
		strictEqual(readFileSync(w.trashed(name), "utf8"), "MOVE");
	}) },
	{ name: "T24 A: an artifact file replaced by an identical copy after the scan keeps its row", run: (m) => withCleanup(m, async (w) => {
		// Given: an ended request's artifact and the identity a scan saw.
		const done = w.running("copy");
		const request = w.store.getAgentRequest(done.request.id)!;
		const [artifact] = w.artifacts.prepareResult({ requestId: request.id, expectedRevision: request.revision, files: [{ bytes: Buffer.from("SAME"), name: "s.txt", mediaType: "text/plain" }] }, done.binding);
		w.end(done);
		const scanned = w.item("artifact", artifact!.id)!;
		strictEqual(scanned.keep, null);
		// When: its file is replaced by a copy with the same bytes.
		const path = join(w.root, ".collaboration", "artifacts", artifact!.sealedName);
		writeFileSync(join(w.root, "same-copy"), readFileSync(path));
		renameSync(join(w.root, "same-copy"), path);
		// Then: the selection is refused before the tombstone; the row and the file stay.
		throws(() => w.artifacts.trashCleanup(artifact!.id, scanned.identity), { code: "file_changed" });
		notStrictEqual(w.store.agentArtifact(artifact!.id)?.state, "trashed");
		ok(existsSync(path));
	}) },
	{ name: "T24 F: an ended request whose execution is still running or unknown keeps its workspace", run: (m) => withCleanup(m, async (w) => {
		// Given: a request whose delivery was attempted, then the owner's next input interrupted it (a final state) while it runs.
		const item = w.enqueue("interrupted");
		w.admit(item);
		const work = w.workspace(item.request.id);
		w.store.recordAgentBinding({ ...w.target, inputId: "owner:target:2", ownerInputRevision: 1 });
		strictEqual(w.store.getAgentRequest(item.request.id)?.state, "interrupted");
		// Then: its workspace is kept while the execution runs.
		strictEqual(w.item("workspace", work.join("/"))?.keep, "activation_running");
		// When: the native connection was lost and the attempted delivery became unknown.
		w.store.markUncertainAgentDeliveries();
		// Then: it is kept as unknown, never as deletable.
		strictEqual(w.item("workspace", work.join("/"))?.keep, "activation_unknown");
	}) },
	{ name: "T24 A: a live owner in this process keeps its lock when its record names a dead PID", run: (m) => withAgent(m.control, async (f) => {
		// Given: session-a holds the lock; its record is changed to name a dead PID (fail-first L4 input).
		writeFileSync(join(f.knowledge, ".lock"), JSON.stringify({ ...lockRecord(f.knowledge), pid: await deadPid() }));
		// When/Then: another session is refused and the owner still writes.
		const other = await f.start("session-b");
		deepStrictEqual(await f.call(other, "write", { path: "notes/b.md", content: "B" }), LOCKED);
		strictEqual(await f.call(f.api, "write", { path: "notes/a.md", content: "A" }), undefined);
		strictEqual(existsSync(join(f.knowledge, "notes/b.md")), false);
	}) },
	{ name: "T24 A: an older bridge's record is kept while its PID lives and taken over once no process has that PID", run: (m) => withAgent(m.control, async (f) => {
		// Given: a record an older bridge wrote (no incarnation, no kernel lock) for a live PID.
		await f.api.emit("session_shutdown");
		writeFileSync(join(f.knowledge, ".lock"), JSON.stringify({ sessionId: "older-bridge", pid: process.pid }));
		const next = await f.start("session-n");
		// Then: its owner may still be running, so the lock stays.
		ok(warned(next));
		deepStrictEqual(await f.call(next, "write", { path: "notes/n.md", content: "N" }), LOCKED);
		// When: no process has that PID any more.
		writeFileSync(join(f.knowledge, ".lock"), JSON.stringify({ sessionId: "older-bridge", pid: await deadPid() }));
		// Then: the session takes it over and records its own incarnation.
		strictEqual(await f.call(next, "write", { path: "notes/n.md", content: "N" }), undefined);
		const now = lockRecord(f.knowledge);
		strictEqual(now.sessionId, "session-n");
		strictEqual(typeof now.incarnation, "string");
	}) },
	{ name: "T24 H: an ended request's workspace, receipt and sealed file are candidates and only the selected one moves to the product trash", run: (m) => withCleanup(m, async (w) => {
		// Given: a request ran a snapshot (its sealed file and receipt) and wrote its workspace, then ended; a crashed publish left a pending file.
		const done = w.running("done");
		const file = w.sealed("SNAPSHOT");
		w.receipt("k-done", { payload: "p", requestId: done.request.id }, { ok: true, requestId: done.request.id, files: [{ sealedName: file }] });
		const work = w.workspace(done.request.id);
		w.end(done);
		writeFileSync(join(w.root, ".collaboration", "artifacts", ".pending-crashed"), "PARTIAL");
		// When: housekeeping scans.
		const items = await w.candidates();
		const verdict = (kind: string, key: string) => items.find((entry) => entry.candidate.details?.kind === kind && entry.candidate.details?.key === key)?.verdict.kind;
		// Then: every leftover is a deletable candidate, and the scan moved nothing.
		deepStrictEqual([verdict("workspace", work.join("/")), verdict("receipt", ".collaboration/snapshots/k-done"), verdict("seal", seal(file)), verdict("pending", seal(".pending-crashed"))],
			["act", "act", "act", "act"]);
		ok(existsSync(join(w.root, ...work)));
		// When: the operator selects only the workspace.
		const picked = items.find((entry) => entry.candidate.details?.kind === "workspace")!.candidate;
		const result = await w.housekeeping.clean({ ids: [picked.id] }, "operator");
		// Then: only it moved, whole, into the product trash; the rest stay in place and nothing is deleted for good.
		deepStrictEqual(result.cleaned.map((c) => c.id), [picked.id]);
		strictEqual(existsSync(join(w.root, ...work)), false);
		strictEqual(readFileSync(w.trashed("work", "agent", "1", done.request.id, "outputs", "draft.txt"), "utf8"), `draft of ${done.request.id}`);
		ok(existsSync(join(w.root, ".collaboration", "snapshots", "k-done", "complete.json")));
		ok(existsSync(join(w.root, ".collaboration", "artifacts", file)));
		ok(existsSync(join(w.root, ".collaboration", "artifacts", ".pending-crashed")));
		deepStrictEqual(w.audit.map((line) => [line.id, line.verdict, line.method, line.ok]), [[picked.id, "act", "trash", true]]);
	}) },
	{ name: "T24 F: a refused DB commit, a tombstone whose move did not happen and a crashed publish leave deletable leftovers; a replayed receipt leaves none", run: (m) => withCleanup(m, async (w) => {
		// Given: a result sealed, then refused by the DB (fail-first C1: never a candidate).
		const refused = w.running("refused");
		const orphan = w.refusedResult(refused, "REFUSED");
		w.end(refused);
		strictEqual(w.item("seal", seal(orphan))?.keep, null);
		// And: a receipt claimed twice (a snapshot replay; fail-first C2 left a pending file each time).
		w.receipt("k-replay", { payload: "p", requestId: refused.request.id });
		throws(() => w.receipt("k-replay", { payload: "p", requestId: refused.request.id }), { code: "file_exists" });
		deepStrictEqual(readdirSync(join(w.root, ".collaboration", "snapshots", "k-replay")), ["claim.json"]);
		// And: an artifact whose tombstone was written but whose move to the trash did not happen (a crash after the DB commit).
		const done = w.running("tombstone");
		const request = w.store.getAgentRequest(done.request.id)!;
		const [artifact] = w.artifacts.prepareResult({ requestId: request.id, expectedRevision: request.revision, files: [{ bytes: Buffer.from("TOMBSTONED"), name: "t.txt", mediaType: "text/plain" }] }, done.binding);
		w.end(done);
		strictEqual(w.store.trashAgentArtifact(artifact!.id).state, "trashed");
		const tomb = w.item("seal", seal(artifact!.sealedName));
		strictEqual(tomb?.keep, null);
		w.artifacts.trashCleanup(tomb!.key, tomb!.identity);
		strictEqual(readFileSync(w.trashed(artifact!.sealedName), "utf8"), "TOMBSTONED");
		// And: a publish holds its pending file's kernel lock while it writes, so a scan meanwhile keeps it.
		let during: string | null | undefined;
		const original = fs.writeFileSync;
		const spy = spyOn(fs, "writeFileSync").mockImplementationOnce((...args: Parameters<typeof fs.writeFileSync>) => {
			const pending = readdirSync(join(w.root, ".collaboration", "artifacts")).find((name) => name.startsWith(".pending-"));
			during = pending === undefined ? undefined : w.item("pending", seal(pending))?.keep;
			original(...args);
		});
		try { w.sealed("IN FLIGHT"); } finally { spy.mockRestore(); }
		strictEqual(during, "publish_active");
		// And: a publish that crashed while holding the lock (its descriptor closed by the process end) is deletable.
		const pending = join(w.root, ".collaboration", "artifacts", ".pending-writer");
		const fd = m.core.lockFile(pending);
		ok(fd !== null);
		strictEqual(w.item("pending", seal(".pending-writer"))?.keep, "publish_active");
		closeSync(fd!);
		strictEqual(w.item("pending", seal(".pending-writer"))?.keep, null);
		const moved = w.item("pending", seal(".pending-writer"))!;
		w.artifacts.trashCleanup(moved.key, moved.identity);
		ok(existsSync(w.trashed(".pending-writer")));
		strictEqual(existsSync(pending), false);
	}) },
	{ name: "T24 F: open requests, live publishes and unknown owners keep their leftovers", run: (m) => withCleanup(m, async (w) => {
		// Given: an open request with its workspace, a claim-only receipt (its snapshot in flight) and a sealed file no row names yet.
		const open = w.running("open");
		const work = w.workspace(open.request.id);
		w.receipt("k-open", { payload: "p", requestId: open.request.id });
		const inFlight = w.sealed("IN FLIGHT");
		const result = w.sealed("RESULT");
		w.receipt("k-open-done", { payload: "q", requestId: open.request.id }, { ok: true, requestId: open.request.id, files: [{ sealedName: result }] });
		// Then: the open request's files are not candidates, and the sealed file is kept while that snapshot may still name it.
		strictEqual(w.item("workspace", work.join("/")), undefined);
		strictEqual(w.item("receipt", ".collaboration/snapshots/k-open"), undefined);
		strictEqual(w.item("seal", seal(inFlight))?.keep, "snapshot_open");
		strictEqual(w.item("seal", seal(result)), undefined);
		// And: a receipt that names no request (an older bridge) and a workspace of a request with no row are unknown and kept.
		w.receipt("k-older", { payload: "p" });
		const lost = w.workspace("no-such-request");
		strictEqual(w.item("receipt", ".collaboration/snapshots/k-older")?.keep, "receipt_unknown");
		strictEqual(w.item("workspace", lost.join("/"))?.keep, "request_unknown");
		const older = w.item("receipt", ".collaboration/snapshots/k-older")!;
		throws(() => w.artifacts.trashCleanup(older.key, older.identity), { code: "receipt_unknown" });
		ok(existsSync(join(w.root, ".collaboration", "snapshots", "k-older", "claim.json")));
		// When: the open request ends, its files become deletable and the sealed file it never named stays until no snapshot is open.
		w.end(open);
		strictEqual(w.item("workspace", work.join("/"))?.keep, null);
		strictEqual(w.item("receipt", ".collaboration/snapshots/k-open")?.keep, null);
		strictEqual(w.item("seal", seal(result))?.keep, null);
		strictEqual(w.item("seal", seal(inFlight))?.keep, null);
		// And: a pending file a live writer holds is kept at the scan, and a move that meets the writer's lock is refused.
		const pending = join(w.root, ".collaboration", "artifacts", ".pending-live");
		writeFileSync(pending, "PARTIAL");
		const scanned = w.item("pending", seal(".pending-live"))!;
		strictEqual(scanned.keep, null);
		const fd = m.core.lockFile(pending);
		try {
			const kept = await w.housekeeping.clean({ collectors: ["agent-collaboration"] }, "operator");
			ok(kept.kept.some((entry) => entry.why === "publish_active"));
			throws(() => w.core.move({ from: scanned.parts, to: [".collaboration", "trash", ".pending-live"], kind: "file", expected: scanned.identity, unlocked: true }), { code: "file_busy" });
			ok(existsSync(pending));
		} finally { if (fd !== null) closeSync(fd); }
	}) },
	{ name: "T24 A: a path replaced after the scan is never moved", run: (m) => withCleanup(m, async (w) => {
		// Given: an ended request's artifact that no grant keeps (fail-first C5: the replacement was moved).
		const done = w.running("replaced");
		const request = w.store.getAgentRequest(done.request.id)!;
		const [artifact] = w.artifacts.prepareResult({ requestId: request.id, expectedRevision: request.revision, files: [{ bytes: Buffer.from("ORIGINAL"), name: "o.txt", mediaType: "text/plain" }] }, done.binding);
		const orphan = w.refusedResult(done, "ORPHAN");
		const work = w.workspace(done.request.id);
		w.end(done);
		const items = await w.candidates();
		const id = (kind: string, key: string) => items.find((entry) => entry.candidate.details?.kind === kind && entry.candidate.details?.key === key)!.candidate.id;
		const ids = [id("artifact", artifact!.id), id("seal", seal(orphan)), id("workspace", work.join("/"))];
		// When: each path is replaced by another entry after the scan.
		for (const name of [artifact!.sealedName, orphan]) {
			writeFileSync(join(w.root, "replacement"), "REPLACEMENT");
			renameSync(join(w.root, "replacement"), join(w.root, ".collaboration", "artifacts", name));
		}
		renameSync(join(w.root, ...work), join(w.root, "moved-away"));
		mkdirSync(join(w.root, ...work));
		const result = await w.housekeeping.clean({ ids }, "operator");
		// Then: nothing moved; the artifact keeps its row; the replacements stay where they are.
		deepStrictEqual(result.cleaned, []);
		deepStrictEqual(result.failed, [{ id: ids[0], error: "artifact_digest_conflict" }]);
		deepStrictEqual(result.missing, [ids[1], ids[2]]);
		strictEqual(w.store.agentArtifact(artifact!.id)?.state, "staged");
		strictEqual(readFileSync(join(w.root, ".collaboration", "artifacts", orphan), "utf8"), "REPLACEMENT");
		strictEqual(existsSync(w.trashed()), false);
		// And: a direct move with the scanned identity is refused as well.
		const scannedSeal = items.find((entry) => entry.candidate.details?.kind === "seal")!.candidate.details!;
		throws(() => w.artifacts.trashCleanup(String(scannedSeal.key), String(scannedSeal.identity)), { code: "file_changed" });
	}) },
	{ name: "T24 A: a reference that appears after the scan keeps a sealed file", run: (m) => withCleanup(m, async (w) => {
		// Given: a sealed file no row names, deletable at the scan.
		const refused = w.running("refused");
		const orphan = w.refusedResult(refused, "ORPHAN");
		w.end(refused);
		const scanned = w.item("seal", seal(orphan))!;
		strictEqual(scanned.keep, null);
		// When: a new request's result names it before the operator's selection.
		const next = w.running("next");
		const request = w.store.getAgentRequest(next.request.id)!;
		w.store.prepareAgentResult({ requestId: request.id, expectedRevision: request.revision, files: [{ sha256: "a".repeat(64), bytes: 6, mediaType: "text/plain", name: "o.txt", sealedName: orphan }] }, next.binding);
		// Then: the selection is no longer a candidate and the file stays.
		throws(() => w.artifacts.trashCleanup(scanned.key, scanned.identity), { code: "no_longer_a_candidate" });
		strictEqual(readFileSync(join(w.root, ".collaboration", "artifacts", orphan), "utf8"), "ORPHAN");
	}) },
	{ name: "T24 A: an unbound stage seal stays while its stage can be used and is a candidate once the stage is invalidated", run: (m) => withCleanup(m, async (w) => {
		// Given: a stage sealed for the target that no request took yet (fail-first C4: trash succeeded).
		const bytes = Buffer.from("stage bytes");
		const sha = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
		const pending = w.store.beginAgentStage({ operationKey: "t24-stage", source: { kind: "agent_path", path: "source/input.txt", sha256: sha },
			target: { agentId: "agent", convId: "target", lifecycleEpoch: 1 }, ownerPrincipalRef: "owner", authority: null }, w.main, w.gate);
		const staged = await w.artifacts.stage(pending.transferId, async () => ({ bytes, name: "input.txt", mediaType: "text/plain" }));
		const identity = w.core.list([".collaboration", "artifacts"]).find((entry) => entry.name === staged.sealedName)!.identity;
		// Then: it is not a candidate and its move is refused.
		strictEqual(w.item("artifact", staged.id), undefined);
		throws(() => w.store.trashAgentArtifact(staged.id), { code: "artifact_busy" });
		throws(() => w.artifacts.trashCleanup(staged.id, identity), { code: "artifact_busy" });
		// When: the owner's next input rebinds the source, which invalidates the unused stage.
		w.store.recordAgentBinding({ ...w.main, inputId: "owner:main:2", ownerInputRevision: 1 });
		strictEqual(w.store.agentStage(pending.transferId)?.state, "invalidated");
		// Then: it is a deletable candidate and the selection moves it to the product trash.
		strictEqual(w.item("artifact", staged.id)?.keep, null);
		w.artifacts.trashCleanup(staged.id, identity);
		strictEqual(w.store.agentArtifact(staged.id)?.state, "trashed");
		strictEqual(readFileSync(w.trashed(staged.sealedName), "utf8"), "stage bytes");
	}) },
];
