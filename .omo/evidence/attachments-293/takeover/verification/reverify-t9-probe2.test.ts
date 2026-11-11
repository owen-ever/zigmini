import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { DRAFT, world } from "../../../../../test/fixtures/attachments/api/world.ts";
import { lifecycleModules } from "../../../../../test/unit/attachment-lifecycle.guards.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m: any = await lifecycleModules(join(resolve(import.meta.dir, "../../../../.."), "src"));
const MiB = 1024 * 1024;
const scope = { ownerPrincipal: "web:p", draftId: DRAFT, convId: "main", convEpoch: 1, recipient: { kind: "main", id: "main", epoch: 1 } };
test("P8b byte quota admits exactly 64 MiB, refuses one more byte, and a discard frees it", () => {
	const w: any = world(m);
	try {
		let n = 0;
		const stage = (bytes: number) => w.store.attachments.select({ scope, operationId: `cccccccc-0000-4000-8000-${String(++n).padStart(12, "0")}`, entryIdentity: { n }, sourceIdentity: { n },
			name: `${n}.txt`, format: "txt", bytes, jobGeneration: crypto.randomUUID() }, w.service.gate);
		const first = stage(10 * MiB);
		for (let i = 0; i < 5; i++) stage(10 * MiB);
		expect(stage(4 * MiB).state).toBe("snapshotting");
		let error: any;
		try { stage(1); } catch (e) { error = e; }
		expect([error?.code, error?.status]).toEqual(["staging_quota_exceeded", 429]);
		expect(w.store.db.query("SELECT count(*) n FROM attachments WHERE state='discarded'").get().n).toBe(0);
		w.store.attachments.discard(scope, first.attachmentId, first.revision, w.service.gate);
		expect(stage(10 * MiB).state).toBe("snapshotting");
	} finally { w.close(); }
});
