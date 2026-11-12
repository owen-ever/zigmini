import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { candidateExecutable } from "../../src/engine/install.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { createQ03Relay } from "../fixtures/attachments/runtime/live-q03-relay.ts";

test("Q03 starts an isolated gateway with the exact subscription model", async () => {
	const candidate = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!candidate) throw new Error("candidate_engine_required");
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-host-")));
	const engine = join(temp, "engine");
	const authPath = join(temp, "synthetic-auth.json");
	const now = Date.now();
	writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
		expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 3_600_000 }],
	} }));
	const relay = createQ03Relay(async () => { throw new Error("unexpected_model_call"); }, "synthetic-access");
	const trash = async (path: string) => renameSync(path, join(home, ".Trash", `${basename(path)}-${Date.now()}`));
	let server: Awaited<ReturnType<typeof startInboxServer>> | undefined;
	try {
		cpSync(candidate, engine, { recursive: true, verbatimSymlinks: true });
		server = await startInboxServer({
			omoBin: candidateExecutable(engine),
			cleanupRoot: trash,
			q03: { candidateRoot: engine, authPath, relayOrigin: relay.origin, protectedHome: home },
			extensions: [new URL("../fixtures/attachments/runtime/q03-tool-observer.ts", import.meta.url).pathname],
		});
		const response = await fetch(`${server.webUrl}/api/model`, { signal: AbortSignal.timeout(20_000) });
		expect(response.status).toBe(200);
		const model = await response.json();
		expect(model.current?.provider).toBe("anthropic-subscription");
		expect(model.current?.id).toBe("claude-opus-5-5");
		const opened = await server.harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: server.mainPath, cwd: server.harness.workDir,
		});
		try {
			const guard = await server.harness.omo.command<{ allowed: string }>("extension_request", {
				sessionId: opened.sessionId, name: "q03.tool-guard", data: {},
			});
			expect(guard.allowed).toBe("zgw_attachment_read");
			const tools = await server.harness.omo.command<{ active: string[]; registered: string[] }>("extension_request", {
				sessionId: opened.sessionId, name: "q03.tools", data: {},
			});
			expect(tools.registered).toContain("zgw_attachment_read");
			expect(tools.active).toContain("zgw_attachment_read");
		} finally { await server.harness.omo.command("close_session", { sessionId: opened.sessionId }); }
		expect(relay.used).toBe(0);
	} finally {
		try { await server?.stop(); }
		finally {
			relay.close();
			await trash(temp);
		}
	}
}, 120_000);
