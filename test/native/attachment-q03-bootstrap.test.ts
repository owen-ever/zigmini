import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { installQ03Bindings } from "../fixtures/attachments/runtime/live-q03-bootstrap.ts";

test("Q03 binds the actual candidate engine to one in-memory account", async () => {
	const root = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!root) throw new Error("candidate_engine_required");
	const core = realpathSync(join(root, "node_modules/@code-yeongyu/senpi/dist/core"));
	const { AuthStorage } = await import(`${core}/auth-storage.js`);
	const lane = await import(`${core}/extensions/builtin/anthropic-subscription/auth-lane.js`);
	const boundary = await import(`${core}/extensions/builtin/anthropic-subscription/auth-lane-boundary.js`);
	const sdk = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
	const now = 2_000_000;
	const credential = {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
		expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 900_001 }],
	};
	const originalCreate = AuthStorage.create;
	const originalRefresher = boundary.activeBoundary.refresher;
	const binding = installQ03Bindings(
		AuthStorage, lane, sdk, credential,
		"http://127.0.0.1:43210/00000000-0000-4000-8000-000000000001", now, () => { throw new Error("unexpected_spawn"); },
	);
	try {
		const memory = AuthStorage.create();
		expect(memory.getStoragePath()).toBeUndefined();
		expect(boundary.activeBoundary.createStore()).toBe(memory);
		const refresher = boundary.activeBoundary.refresher;
		expect(refresher).not.toBe(originalRefresher);
		if (refresher === originalRefresher) throw new Error("q03_refresher_not_restricted");
		await expect(refresher("synthetic-refresh", new AbortController().signal)).rejects.toMatchObject({ code: "credential_unavailable" });
		expect(memory.listSlots("anthropic-subscription")).toHaveLength(1);
		expect(() => sdk.getSdkBoundary().query({ prompt: "", options: { model: "other" } })).toThrow();
	} finally { binding.restore(); }
	expect(AuthStorage.create).toBe(originalCreate);
});
