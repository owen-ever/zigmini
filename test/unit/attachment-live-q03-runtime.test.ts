import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installQ03ModelGuard } from "../fixtures/attachments/runtime/live-q03-runtime.ts";
import { runConfiguredQ03 } from "../fixtures/attachments/runtime/live-q03.ts";

test("Q03 native model runtime rejects other providers and models before dispatch", () => {
	const calls: unknown[] = [];
	const prototype = {
		stream(model: unknown) { calls.push(model); return "stream"; },
		streamSimple(model: unknown) { calls.push(model); return "simple"; },
	};
	const original = { ...prototype };
	const binding = installQ03ModelGuard(prototype);
	try {
		const approved = { provider: "anthropic-subscription", id: "claude-opus-5-5" };
		expect(prototype.stream(approved)).toBe("stream");
		expect(prototype.streamSimple(approved)).toBe("simple");
		for (const model of [
			{ provider: "anthropic", id: "claude-opus-5-5" },
			{ provider: "openai", id: "claude-opus-5-5" },
			{ provider: "anthropic-subscription", id: "claude-sonnet-5-5" },
			null,
		]) {
			expect(() => prototype.stream(model)).toThrow();
			expect(() => prototype.streamSimple(model)).toThrow();
		}
		expect(calls).toEqual([approved, approved]);
	} finally { binding.restore(); }
	expect(prototype.stream).toBe(original.stream);
	expect(prototype.streamSimple).toBe(original.streamSimple);
});

test("Q03 refuses experimental host isolation without a synthetic transport", async () => {
	await expect(runConfiguredQ03({
		candidateRoot: "/missing", authPath: "/missing", hostNetworkSandbox: true,
	})).rejects.toMatchObject({ code: "invalid_request" });
});

test("Q03 refuses an unverified live host before reading credentials", async () => {
	const missing = join(tmpdir(), `q03-missing-${crypto.randomUUID()}`);
	await expect(runConfiguredQ03({
		candidateRoot: "/missing", authPath: missing,
	})).rejects.toMatchObject({ code: "host_network_unverified" });
});

test("Q03 retains the synthetic transport path", async () => {
	const missing = join(tmpdir(), `q03-missing-${crypto.randomUUID()}`);
	let sent = false;
	await expect(runConfiguredQ03({
		candidateRoot: "/missing", authPath: missing,
		offlineTransport: async () => { sent = true; return new Response(); },
	})).rejects.toMatchObject({ code: "ENOENT" });
	expect(sent).toBe(false);
});
