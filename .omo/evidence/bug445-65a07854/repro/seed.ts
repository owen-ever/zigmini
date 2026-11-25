// Scratch (bug 445): builds an isolated gateway home whose database has a production-like size and shape.
// Usage: bun seed.ts <home> [events=160000] [openMain=25]
// Only synthetic values. Never point this at ~/.zigmini.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const [home, eventsArg, openArg] = process.argv.slice(2);
if (!home || home.startsWith(join(homedir(), ".zigmini"))) throw new Error("isolated home required");
const WT = process.env.ZGW_WT;
if (!WT) throw new Error("ZGW_WT required");
const { Store } = await import(join(WT, "src/store.ts"));

const TOTAL = Number(eventsArg ?? 160_000);
const OPEN_MAIN = Number(openArg ?? 25);
const data = join(home, "data");
mkdirSync(join(home, "secrets"), { recursive: true, mode: 0o700 });
writeFileSync(join(home, "secrets", "omo-ws-token"), "synthetic-token-bug445\n", { mode: 0o600 });
const store = new Store(data);
const db = (store as any).db;

// Deterministic pseudo random, so the same seed builds the same database.
let x = 445;
const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const filler = (n: number) => "lorem ipsum dolor sit amet ".repeat(Math.ceil(n / 27)).slice(0, n);

store.createConversation("main", "main");
store.setThread("main", "/sessions/main.jsonl");
const agents = Array.from({ length: 12 }, (_, i) => `agent-${i}`);
for (const a of agents) store.createConversation(a, a);

const types = ["message.user", "message.assistant", "turn.completed", "notice", "main.input", "main.input.ack", "work.update", "message.stats", "session.compaction", "action.request", "action.resolved"];
const insert = db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, ?)");
const t0 = Date.parse("2026-10-01T00:00:00.000Z");
const openAt = new Set(Array.from({ length: OPEN_MAIN }, (_, i) => Math.floor(((i + 0.5) / OPEN_MAIN) * TOTAL)));
const openSeqs: number[] = [];
db.transaction(() => {
	for (let i = 0; i < TOTAL; i++) {
		const conv = rnd() < 0.78 ? "main" : agents[Math.floor(rnd() * agents.length)]!;
		const r = rnd();
		const size = r < 0.7 ? 200 + Math.floor(rnd() * 600) : r < 0.97 ? 1000 + Math.floor(rnd() * 3000) : 8000 + Math.floor(rnd() * 32000);
		const type = types[Math.floor(rnd() * types.length)]!;
		const ts = new Date(t0 + i * 30_000).toISOString();
		const row = insert.run(openAt.has(i) ? "main" : conv, openAt.has(i) ? "message.user" : type, JSON.stringify({ text: filler(size), turnId: `t${i}` }), ts);
		if (openAt.has(i)) openSeqs.push(Number(row.lastInsertRowid));
		// Old decision operations and native permission evidence, spread through history.
		if (i % 80 === 0) insert.run("main", "decision.operation", JSON.stringify({ decisionId: `closed-${i}`, targetScope: "conv:main", mainInputSeq: null, commandId: null,
			request: { submissionId: `sub-${i}`, mode: "answer", expectedRevision: 1, response: { value: "A" } } }), ts);
		if (i % 400 === 0) insert.run("main", "decision.native.asked", JSON.stringify({ scope: "conv:main", sourceSessionPath: "/sessions/main.jsonl",
			nativePermission: { requestID: `r${i}`, sessionID: "s", correlationId: `c${i}` } }), ts);
	}
})();

// Closed history decisions (the inbox keeps them; allDecisions reads them all).
const closed = db.query(`INSERT INTO decisions (id, revision, owner_conv, scope, work_id, source_session_path, source_request_id, source_command_seq,
	legacy_action_id, method, permission, required, payload, binding_state, deadline_at, status, submission_id, submission_revision, submission_mode,
	answer, command_id, answer_route, superseded_by, reason, created_at, updated_at)
	VALUES (?, 2, 'main', 'conv:main', NULL, '/sessions/main.jsonl', ?, NULL, NULL, 'select', 0, 1, ?, 'closed', NULL, 'delivered', ?, 1, 'answer', ?, NULL, 'live_response', NULL, NULL, ?, ?)`);
db.transaction(() => {
	for (let i = 0; i < 3000; i++) {
		const at = new Date(t0 + i * 60_000).toISOString();
		closed.run(`closed-${i}`, `req-${i}`, JSON.stringify({ title: `Card ${i}`, body: filler(600), options: ["A", "B"] }), `sub-${i}`, JSON.stringify({ value: "A" }), at, at);
	}
})();

// Open main cards from across the history (git guard cards, questions answered later, permission checks).
for (const [n, seq] of openSeqs.entries()) {
	store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: `open-${n}`,
		method: process.env.SEED_METHOD ?? "question", payload: { title: `Open card ${n}`, body: filler(800), sourceEventSeq: seq }, bindingState: n % 3 === 0 ? "unknown" : "live" });
}
const PERMISSIONS = Number(process.env.SEED_PERMISSIONS ?? 8);
for (let n = 0; n < PERMISSIONS; n++) {
	const key = { sessionID: `native-${n}`, requestID: `perm-${n}`, correlationId: `corr-${n}` };
	const owner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
	store.recordNativePermissionEvidence(owner, "asked", { ...key, id: key.requestID });
	const asked = store.createDecision({ ownerConv: "main", scope: "conv:main", sourceSessionPath: owner.sessionPath, sourceRequestId: `perm-req-${n}`,
		method: "select", permission: true, payload: { title: `Permission ${n}`, options: ["Allow once", "Allow always", "Deny"], nativePermission: key }, bindingState: "live" });
	store.claimDecision(asked.id, { expectedRevision: asked.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } },
		{ sourceSessionPath: owner.sessionPath, sourceRequestId: asked.sourceRequestId });
	const submitted = store.getDecision(asked.id)!;
	store.transitionDecision(submitted.id, submitted.revision, { status: "needs_review", reason: "receipt_unknown" });
}
const sizes = db.query("SELECT COUNT(*) AS n FROM events").get();
const open = db.query("SELECT status, COUNT(*) AS n FROM decisions GROUP BY status").all();
store.close();
console.log(JSON.stringify({ home: home.replace(homedir(), "~"), events: sizes.n, decisions: open, openMain: openSeqs.length }));
