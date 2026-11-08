import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { build, cleanup, nativeBuild } from "../fixtures/attachments/documents/native-harness.ts";
import { load, world } from "../fixtures/attachments/api/world.ts";
import { GUARDS } from "./attachment-api-pdf.guards.ts";

// The real PDFKit helper needs Darwin; portable CI has no equivalent parser to substitute.
describe.skipIf(process.platform !== "darwin")("real PDF representations through the managed reader", () => {
	beforeAll(build, 120_000);
	afterAll(cleanup);
	const src = join(import.meta.dir, "../../src");
	for (const guard of GUARDS) test(guard.name, async () => {
		const w = world(await load(src), { helper: await nativeBuild() });
		try { await guard.run(w); } finally { w.close(); }
	}, 120_000);

	test("the picker registry evicts the oldest record past the per-principal limit", async () => {
		const { HostPicker } = await import(join(src, "attachments/host-selector.ts"));
		const native = { list: async () => ({ entries: [] }) };
		const picker = new HostPicker({ native, runtimeHome: "/unused", generation: "g", current: () => true });
		const scope = { ownerPrincipal: "web:a", principalRevision: 1, draftId: "11111111-1111-4111-8111-111111111111", convId: "c", convEpoch: 1, recipient: { kind: "main", id: "main", epoch: 1 }, generation: "g" };
		const ids: string[] = [];
		for (let n = 0; n < 9; n++) ids.push((await picker.create(scope)).pickerId);
		expect(() => picker.scopeOf("web:a", ids[0] ?? "")).toThrow("picker_scope_mismatch");
		expect(picker.scopeOf("web:a", ids[8] ?? "").convId).toBe("c");
	});
});
