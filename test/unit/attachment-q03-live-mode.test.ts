import { expect, test } from "bun:test";
import { configuredQ03Mode } from "../fixtures/attachments/runtime/live-q03-cli.ts";
import { runConfiguredQ03 } from "../fixtures/attachments/runtime/live-q03.ts";

test("configured Q03 without a transport flag stays in the blocked mode", () => {
	expect(configuredQ03Mode(["--scenario", "Q03", "--provider", "configured"])).toBe("blocked");
	expect(configuredQ03Mode(["--provider", "configured", "--scenario", "Q03"])).toBe("blocked");
});

test("configured Q03 enables live transport only with the exact sdk-isolated flag", () => {
	expect(configuredQ03Mode(["--scenario", "Q03", "--provider", "configured", "--transport", "sdk-isolated"])).toBe("sdk-isolated");
	expect(configuredQ03Mode(["--scenario", "Q03", "--provider", "configured", "--transport", "live"])).toBeUndefined();
	expect(configuredQ03Mode(["--scenario", "Q03", "--provider", "configured", "--transport"])).toBeUndefined();
	expect(configuredQ03Mode(["--scenario", "Q01", "--provider", "configured", "--transport", "sdk-isolated"])).toBeUndefined();
});

test("configured Q03 refuses a live run that also injects a synthetic transport", async () => {
	await expect(runConfiguredQ03({
		candidateRoot: "/missing", authPath: "/missing", liveTransport: true,
		offlineTransport: async () => new Response(null, { status: 500 }),
	})).rejects.toMatchObject({ code: "invalid_request" });
});

test("configured Q03 live mode passes the host interlock and reads the credential store", async () => {
	await expect(runConfiguredQ03({ candidateRoot: "/missing", authPath: "/missing", liveTransport: true }))
		.rejects.toMatchObject({ code: "ENOENT" });
});
