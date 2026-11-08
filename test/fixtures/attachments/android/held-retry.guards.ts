import { strict as assert } from "node:assert";
import { load, trash, world, type Modules } from "../api/world.ts";

export { load };

type Frame = { type: string; seq?: number; data: Record<string, unknown> };

async function retry(m: Modules, status: string | null) {
	const w = world(m);
	try {
		const { Hub, DialogGate } = m;
		let plans = 0;
		const replies: Frame[] = [];
		const omo = { protocolInfo: { capabilities: [] }, command: async (type: string) => type === "open_session" ? { sessionId: "rpc", sessionPath: "/s" } : {} };
		const bindings = { bind: () => ({ secret: "", identity: { sessionIncarnation: "i" } }), retire() {}, setInput() {} };
		const existing = w.store.appendEvent("main", "message.user", { text: "held", origin: "owner-attachment", attachments: [] });
		const documents = {
			bindings, lifecycleEpoch: () => 1, plan: async () => { plans += 1; return { findings: null, body: "held" }; },
			commit: () => ({ fresh: false, messageSeq: existing.seq, attachments: [] }),
			dispatchDocuments: () => ({ documents: [], attachments: [] }),
		};
		const guard = { existing: () => status === null ? null : { id: "h", status }, hold() {}, check: () => null };
		const hub = new Hub(w.store, new DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents, guard }, () => undefined);
		hub.attachOmo(omo);
		hub.onOmoStatus("ready");
		await hub.sendDocuments({ convId: "main", text: "held", src: { channel: "web" }, trust: "owner", images: [], referenceIds: undefined, attachments: ["a"],
			submissionId: crypto.randomUUID(), principal: "web:p", reply: (frame: unknown) => replies.push(frame as Frame) });
		return { plans, replies, seq: existing.seq };
	} finally {
		w.store.close();
		trash(w.root);
	}
}

function receipts(m: Modules, run: (attachments: { retryReceipt(conv: string, id: string, digest: string): unknown }) => void) {
	const w = world(m);
	try {
		const db = w.store["db"];
		db.run("PRAGMA foreign_keys=OFF");
		db.query("INSERT INTO attachment_operations VALUES (?,?,?,?,?,?)").run("submission:main", "submission", "known", "digest", "a", "{}");
		db.query("INSERT INTO attachment_submissions VALUES (?,?,?,?,?)").run("main", "known", "stored", 7, JSON.stringify({ messageSeq: 7 }));
		db.query("INSERT INTO attachment_operations VALUES (?,?,?,?,?,?)").run("submission:main", "submission", "no-row", "digest", "a", "{}");
		run(w.store.attachments);
	} finally {
		w.store.close();
		trash(w.root);
	}
}

const conflict = (run: () => unknown) => assert.throws(run, (error: { code?: string }) => error.code === "submission_conflict");

export const GUARDS = [
	{ name: "held-approved-retry-reaches-the-receipt", run: async (m: Modules) => {
		const { plans, replies, seq } = await retry(m, "sent");
		assert.equal(plans, 1);
		assert.equal(replies.length, 1);
		assert.equal(replies[0]?.seq, seq);
	} },
	{ name: "held-without-a-hold-is-planned", run: async (m: Modules) => { assert.equal((await retry(m, null)).plans, 1); } },
	...["pending", "processing", "cancelled"].map(status => ({ name: `held-${status}-stays-held`, run: async (m: Modules) => {
		const { plans, replies } = await retry(m, status);
		assert.equal(plans, 0);
		assert.equal(replies.length, 0);
	} })),
	{ name: "store-exact-retry-returns-the-original-receipt", run: (m: Modules) => receipts(m, a => {
		assert.deepEqual(a.retryReceipt("main", "known", "digest"), { messageSeq: 7 });
	}) },
	{ name: "store-unknown-submission-is-not-a-retry", run: (m: Modules) => receipts(m, a => {
		assert.equal(a.retryReceipt("main", "unknown", "digest"), null);
	}) },
	{ name: "store-changed-payload-conflicts", run: (m: Modules) => receipts(m, a => {
		conflict(() => a.retryReceipt("main", "known", "changed"));
	}) },
	{ name: "store-missing-receipt-conflicts", run: (m: Modules) => receipts(m, a => {
		conflict(() => a.retryReceipt("main", "no-row", "digest"));
	}) },
];
