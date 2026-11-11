import { expect, test } from "bun:test";
import { join } from "node:path";
import { load, world } from "../../../../../test/fixtures/attachments/api/world.ts";

const m = await load(join(import.meta.dir, "../../../../../src"));

test("late release loses to a committed revoke, and a revoked file cannot be sent again", async () => {
	const w = world(m);
	try {
		const { attachmentId: id } = await w.select("a.txt", "secret-body");
		const accepted = await w.send({ attachments: [id] });
		const grantId = accepted.attachments[0]?.grantId;
		const b = w.bind();
		w.barrier.before = async () => {
			w.barrier.before = undefined;
			const revoked = await w.web(`/api/attachments/${id}/revoke`, { body: { grantId, expectedRevision: 1 } });
			expect(revoked.status).toBe(200);
		};
		const late = await w.read(b, { attachmentId: id, view: "text" });
		const text = await late.response.text();
		expect(late.response.status).toBe(410);
		expect(text.includes("secret-body")).toBe(false);
		expect((await w.read(b, { attachmentId: id, view: "text" })).response.status).toBe(410);
		await expect(w.send({ attachments: [id] })).rejects.toMatchObject({ code: expect.any(String) });
		const leases = w.store.db?.query?.("SELECT count(*) AS n FROM attachment_read_leases").get();
		console.log("T6_PROBE leases", JSON.stringify(leases));
	} finally { w.close(); }
});
