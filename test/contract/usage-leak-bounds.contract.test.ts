import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { WorkRouter, type WorkRequest } from "../../src/work.ts";
import { type Harness, startHarness } from "./harness.ts";

// Usage leak 1, 2, 4, 6 (work 90f218a9): main's work tools answer through the real authenticated HTTP route with a
// bounded body, even with a production-sized history (about 470 works, 300 answered questions behind one question that
// awaits a replacement, 600 updates).
// The SIZE lines are the before/after evidence.

setDefaultTimeout(120_000);

let h: Harness;
let router: WorkRouter | undefined;
const server = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	fetch: (req) => router && h ? router.handleHttp(req, true, h.token) : new Response("fixture starting", { status: 503 }),
});

beforeAll(async () => { h = await startHarness({ workUrl: `http://127.0.0.1:${server.port}` }); }, 120_000);
afterAll(async () => { router?.stop(); await server.stop(true); await h?.stop(); }, 180_000);

test("main work tools answer a large history with bounded bodies over the real route", async () => {
	const db = new Store(join(h.home, "usage-leak-db"));
	db.createConversation("main", "main");
	const mainPath = join(h.sessionDir, "usage-leak-main.jsonl");
	db.setThread("main", mainPath);
	router = new WorkRouter(db, h.omo, { sessionDir: h.sessionDir, permissionPreset: "read-only", onPublished() {}, onUpdate() {}, onError() {} });
	await router.onStatus("ready");
	await h.omo.command("open_session", { sessionPath: mainPath, cwd: h.workDir, kind: "interactive", permissionPreset: "read-only",
		retain_on_disconnect: true, context: { zgw_conv: "main" }, auto_title: false });

	const ids: string[] = [];
	for (let i = 0; i < 470; i++) {
		const { work, command } = db.createWork({ ownerConv: "main", title: `history work ${i}`, goal: "goal ".repeat(150), cwd: h.workDir,
			sessionPath: join(h.sessionDir, `usage-leak-${i}.jsonl`), requestKey: `usage-leak-${i}`, sourceSessionPath: mainPath,
			payload: { instructions: "instructions ".repeat(60) } });
		if (i < 460) db.recordWorkUpdate(work.id, { sourceKey: `done-${i}`, kind: "completed", commandSeq: command.seq, summary: "done ".repeat(40), details: { result: "r".repeat(300) } });
		ids.push(work.id);
	}
	const lingering = db.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: mainPath, sourceRequestId: "lingering",
		method: "select", payload: { title: "lingering", body: "context ".repeat(280), options: ["A", "B"] }, bindingState: "unknown" });
	db.claimDecision(lingering.id, { expectedRevision: lingering.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	for (let i = 0; i < 300; i++) {
		const decision = db.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: mainPath, sourceRequestId: `q-${i}`,
			method: "select", payload: { title: `question ${i}`, body: "context ".repeat(280), options: ["A", "B"] }, bindingState: "unknown" });
		db.transitionDecision(decision.id, decision.revision, { status: "closed", reason: "answered" });
	}
	const busy = ids.at(-1)!;
	const seq = db["listWorkCommands"](busy)[0]!.seq;
	for (let i = 0; i < 600; i++) {
		db.recordWorkUpdate(busy, { sourceKey: `u-${i}`, kind: i % 4 ? "observation" : "progress", commandSeq: i % 4 ? null : seq,
			summary: "update ".repeat(30), details: { step: i, note: "n".repeat(300) } });
	}
	// The completed works' reports are published, as in production; the busy work keeps its progress unreported.
	db.publishWorkUpdates("main", ids.slice(0, 460).flatMap((id) => db["listWorkUpdates"](id).filter((u) => u.kind === "completed").map((u) => u.id)), "published");

	let key = 0;
	const size = async (operation: WorkRequest["operation"], payload: Record<string, unknown>) => {
		const response = await fetch(`http://127.0.0.1:${server.port}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation, payload, sourceSessionPath: mainPath, requestKey: JSON.stringify([mainPath, `m-${++key}`]) }),
			signal: AbortSignal.timeout(30_000),
		});
		const body = await response.text();
		expect(response.status).toBe(200);
		console.log(`SIZE ${JSON.stringify({ operation, payload, chars: body.length })}`);
		return body.length;
	};
	const sizes = {
		listOmitted: await size("list", {}),
		listActive: await size("list", { filter: "active" }),
		listAll: await size("list", { filter: "all" }),
		listUnreported: await size("list", { filter: "unreported" }),
		get: await size("get", { work_id: busy }),
	};
	expect(sizes.listOmitted).toBeLessThan(60_000);
	expect(sizes.listActive).toBeLessThan(60_000);
	expect(sizes.listUnreported).toBeLessThan(60_000);
	expect(sizes.listAll).toBeLessThan(20_000);
	expect(sizes.get).toBeLessThan(60_000);
	db.close();
});
