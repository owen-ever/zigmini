import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { runConfiguredQ03 } from "../fixtures/attachments/runtime/live-q03.ts";
import { Q03BoundaryError } from "../fixtures/attachments/runtime/live-q03-policy.ts";
import { ledger } from "../fixtures/attachments/runtime/world.ts";

test("Q03 configured gateway reaches only a synthetic provider and reports its failure", async () => {
	const candidateRoot = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!candidateRoot) throw new Error("candidate_engine_required");
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-offline-")));
	const authPath = join(temp, "synthetic-auth.json");
	const now = Date.now();
	let requests = 0;
	let destination = "";
	const resourceMark = ledger.resources.length;
	try {
		writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
			type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
			expires: 4_102_444_800_000,
			accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 3_600_000 }],
		} }));
		let failure: unknown;
		try {
			await runConfiguredQ03({
				candidateRoot, authPath,
				offlineTransport: async (url) => {
					requests += 1;
					destination = url;
					return Response.json({ type: "error", error: { type: "invalid_request_error", message: "synthetic" } }, { status: 400 });
				},
			});
		} catch (error) { failure = error; }
		if (!(failure instanceof Q03BoundaryError)) throw new Error("unexpected_failure_type");
		expect(failure.code).toBe("provider_failure");
		expect(requests).toBeGreaterThan(0);
		expect(requests).toBeLessThanOrEqual(3);
		expect(destination.startsWith("https://api.anthropic.com/v1/messages")).toBe(true);
		expect(ledger.resources.slice(resourceMark).find((resource) => resource.kind === "q03-root")?.state).toBe("trashed");
	} finally {
		renameSync(temp, join(home, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}, 180_000);
