import { expect, test } from "bun:test";
import { SCENARIOS } from "../fixtures/attachments/runtime/scenarios.ts";

for (const id of ["Q01", "Q02", "Q06", "Q07", "Q08-swap", "J01-ux", "J01-isolation", "J01-traversal", "J01-revoke", "T21-authority"]) {
	test.if(process.platform === "darwin")(`${id} holds on a real isolated gateway`, async () => {
		const outcome = await SCENARIOS[id]!(() => undefined);
		expect(outcome).toMatchObject({ status: "passed" });
	}, 300_000);
}
