import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { CutoverController, cutoverLedger } from "../../src/cutover.ts";
import { Hub } from "../../src/hub.ts";
import { bounded } from "../../src/maintenance.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";

test("retained binding completes under the admission fence before release", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-cutover-rebind-unit-"));
	const store = new Store(root);
	store.createConversation("main", "main");
	const path = join(root, "main.jsonl");
	store.setThread("main", path);
	const hub = new Hub(store, new DialogGate(60_000), { name: "unused", transcribe: async () => "" },
		{ cwd: root, sessionDir: root, permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	const work = new WorkRouter(store, {
		currentStatus: "ready",
		async command() { throw new Error("unexpected native command in fence test"); },
		send() { throw new Error("unexpected native send in fence test"); },
	}, { sessionDir: root, permissionPreset: "read-only", onPublished() {} });
	const entered = Promise.withResolvers<void>();
	const finish = Promise.withResolvers<void>();
	const controller = new CutoverController(hub, work, store, "fixture-token", async (paths) => {
		expect(paths).toEqual([path]);
		entered.resolve();
		await finish.promise;
	}, "read-only");
	const request = (body: Record<string, unknown>) => controller.handle(new Request("http://127.0.0.1/internal/cutover", {
		method: "POST", headers: { authorization: "Bearer fixture-token" }, body: JSON.stringify(body),
	}), true);
	let releasing: Promise<Response> | undefined;
	try {
		await hub.onOmoStatus("ready");
		const id = crypto.randomUUID();
		const cutoff = cutoverLedger(store).sha256;
		expect((await request({ operation: "acquire", id, cutoff })).status).toBe(200);
		releasing = request({ operation: "release", id, cutoff, retainedPaths: [path] });
		await bounded(entered.promise, AbortSignal.timeout(2_000));
		expect(hub.maintenanceOwner()).toBe(id);
		await expect(hub.sendText("main", "concurrent input", { channel: "web", adapter: "unit" }, "owner"))
			.rejects.toThrow("maintenance_held");
		expect(cutoverLedger(store).sha256).toBe(cutoff);
		finish.resolve();
		expect((await releasing).status).toBe(200);
		expect(hub.maintenanceOwner()).toBeNull();
	} finally {
		finish.resolve();
		try { if (releasing) await bounded(releasing, AbortSignal.timeout(2_000)); }
		finally {
			store.close();
			rmSync(root, { recursive: true, force: true });
		}
	}
});
