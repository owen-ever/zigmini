import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startActualFakeProvider } from "./actual_fake_provider.ts";

test.each([
	{ prompt: "ACTUAL_SETUP", expected: { setup: true, continuation: null } },
	{ prompt: "ACTUAL_CONTINUATION fixture-42", expected: { setup: false, continuation: "fixture-42" } },
])("routes $prompt when native appends user context after the fixture command", async ({ prompt, expected }) => {
	// Given: native adds context records after the actual fixture protocol command.
	const root = mkdtempSync(join(tmpdir(), "zgw-fake-routing-"));
	const provider = startActualFakeProvider(root);
	try {
		// When
		const response = await fetch(`${provider.url}/v1/chat/completions`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ messages: [
				{ role: "user", content: prompt },
				{ role: "user", content: "<environment_context>isolated fixture</environment_context>" },
			] }),
			signal: AbortSignal.timeout(5_000),
		});
		await response.text();
		// Then: assert parsed protocol routing, not assistant prose.
		expect(response.status).toBe(200);
		expect(provider.requests).toHaveLength(1);
		expect(provider.requests[0]).toMatchObject(expected);
	} finally {
		provider.stop();
		rmSync(root, { recursive: true, force: true });
	}
});
