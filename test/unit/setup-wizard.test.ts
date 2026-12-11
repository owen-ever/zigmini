import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import * as setup from "../../src/cli/setup.ts";
import * as messages from "../../src/cli/messages.ts";
import * as pair from "../../src/cli/pair.ts";
import * as launchd from "../../src/cli/launchd.ts";
import * as access from "../../src/cli/access.ts";
import * as server from "../../src/cli/onboarding-server.ts";
import { GUARDS } from "./setup-wizard.guards.ts";
import { withSandbox } from "./cli-setup.guards.ts";
import { fakeSystem } from "./cli-launchd.guards.ts";
import { runCommand } from "../../src/cli/main.ts";

for (const guard of GUARDS) test(`setup wizard mutation watch: ${guard.name}`, () => guard.run({ setup, messages, pair, launchd, access, server }), 30_000);

test("pair CLI dispatch reuses saved language instead of the system locale", async () => {
	await withSandbox({}, async (box) => {
		mkdirSync(box.home);
		messages.saveLanguage(box.home, "en");
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ error: "access_url_unknown" }, { status: 503 }) });
		try {
			const fake = fakeSystem();
			const ctx = launchd.systemContext({ HOME: box.user, ZIGMINI_HOME: box.home, LC_ALL: "ko", ZGW_PORT: String(server.port) });
			expect(await runCommand(["pair"], fake.deps, ctx)).toBe(1);
			expect(fake.stderr).toBe(`${messages.message("en", "pairFailed", { reason: messages.message("en", "accessGuidance") })}\n`);
		} finally {
			await server.stop(true);
		}
	});
});
